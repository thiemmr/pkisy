import asyncio
import json
import logging
from collections import defaultdict
from contextlib import suppress

from fastapi import WebSocket
from redis.asyncio import Redis

logger = logging.getLogger(__name__)


class Realtime:
    def __init__(self, redis_url=None):
        self.connections: dict[str, set[WebSocket]] = defaultdict(set)
        self.redis = (
            Redis.from_url(redis_url, decode_responses=True) if redis_url else None
        )
        self.listener = None
        self.pubsub = None

    async def start(self):
        if self.redis:
            await self.redis.ping()
            self.pubsub = self.redis.pubsub()
            await self.pubsub.psubscribe("rooms:*")
            self.listener = asyncio.create_task(self.listen())

    async def listen(self):
        while True:
            try:
                async for message in self.pubsub.listen():
                    if message["type"] == "pmessage":
                        await self.broadcast(
                            message["channel"].split(":", 1)[1],
                            json.loads(message["data"]),
                        )
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Redis listener interrupted; retrying")
                await asyncio.sleep(1)

    async def broadcast(self, room_id, event):
        sockets = list(self.connections.get(room_id, set()))
        if sockets:
            results = await asyncio.gather(
                *(self.send(ws, event) for ws in sockets), return_exceptions=True
            )
            for ws, result in zip(sockets, results):
                if isinstance(result, Exception):
                    self.disconnect(room_id, ws)

    async def send(self, ws, event):
        await asyncio.wait_for(ws.send_json(event), timeout=3)

    async def publish(self, room_id, event):
        if self.redis:
            try:
                await self.redis.publish(
                    f"rooms:{room_id}", json.dumps(event, ensure_ascii=False)
                )
                return
            except Exception:
                logger.exception(
                    "Redis publish failed; local fallback (clients also refresh snapshots)"
                )
        await self.broadcast(room_id, event)

    def disconnect(self, room_id, ws):
        sockets = self.connections.get(room_id)
        if sockets:
            sockets.discard(ws)
            if not sockets:
                self.connections.pop(room_id, None)

    async def close(self):
        if self.listener:
            self.listener.cancel()
            with suppress(asyncio.CancelledError):
                await self.listener
        if self.pubsub:
            await self.pubsub.aclose()
        if self.redis:
            await self.redis.aclose()
