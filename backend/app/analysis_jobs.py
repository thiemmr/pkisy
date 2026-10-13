"""Durable per-room jobs with bounded leases. Reading results never launches a model call."""

import asyncio
import json
import logging
import time
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import or_, select

from . import service
from .ai.analyst import AnalysisValidationError
from .ai.provider import InvalidStructuredOutput, ProviderError
from .game_modes import registry
from .models import Game, ResultAnalysis, ResultFactsRecord, Room

logger = logging.getLogger("result_analyst")
logger.setLevel(logging.INFO)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)


def analysis_for(db, room_id):
    room = db.get(Room, room_id)
    if not room:
        return None
    version = registry.get(db.get(Game, room.game_id).game_mode).analysis_version
    return db.scalar(
        select(ResultAnalysis).where(
            ResultAnalysis.room_id == room_id,
            ResultAnalysis.analysis_version == version,
        )
    )


class AnalysisJobs:
    def __init__(self, factory, analyst, emit):
        self.factory, self.analyst, self.emit = factory, analyst, emit
        self.tasks = {}
        self.loop = None

    async def start(self):
        await asyncio.to_thread(self.retire_legacy)
        self.loop = asyncio.create_task(self.watch())

    def retire_legacy(self):
        # An interrupted old analyst must not keep an existing game waiting.
        # Its cached prose remains quarantined by the versioned read path.
        with service.transaction(self.factory) as db:
            rooms = db.scalars(
                select(Room)
                .join(Game)
                .where(Game.game_mode == "most_likely", Room.status == "ANALYZING")
            )
            for room in rooms:
                if analysis_for(db, room.id) is None:
                    room.status = "FINISHED"
                    room.version += 1

    async def close(self):
        if self.loop:
            self.loop.cancel()
            await asyncio.gather(self.loop, return_exceptions=True)
        tasks = list(self.tasks.values())
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    def schedule(self, room_id):
        if room_id in self.tasks or len(self.tasks) >= 2:
            return
        task = asyncio.create_task(self.run(room_id))
        self.tasks[room_id] = task

        def done(t):
            self.tasks.pop(room_id, None)
            if not t.cancelled() and t.exception():
                logger.error(
                    json.dumps(
                        {
                            "room_id": room_id,
                            "status": "worker_failed",
                            "error_code": "storage_or_delivery_failed",
                        }
                    )
                )

        task.add_done_callback(done)

    def candidates(self):
        with self.factory() as db:
            return list(
                db.scalars(
                    select(ResultAnalysis.room_id)
                    .where(
                        ResultAnalysis.analysis_version.in_(
                            [h.analysis_version for h in registry.handlers.values()]
                        ),
                        or_(
                            ResultAnalysis.status == "pending",
                            (ResultAnalysis.status == "processing")
                            & (ResultAnalysis.lease_expires_at <= int(time.time())),
                        ),
                    )
                    .limit(20)
                )
            )

    async def watch(self):
        while True:
            try:
                for rid in await asyncio.to_thread(self.candidates):
                    self.schedule(rid)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - keep durable polling alive after storage failures
                logger.error('{"status":"worker_poll_failed"}')
            await asyncio.sleep(0.5)

    def claim(self, rid):
        with service.transaction(self.factory) as db:
            room = service.room_for(db, rid, lock=True)
            job = analysis_for(db, rid)
            if not job or job.status in {"completed", "failed"}:
                return None
            if job.status == "processing":
                if (job.lease_expires_at or 0) > int(time.time()):
                    return None
                # Never silently repeat an interrupted, potentially billed call.
                job.status, job.error_code = "failed", "interrupted"
                room.status = "FINISHED"
                room.version += 1
                return (None, None, service.snapshot(db, room), job.attempt_count)
            lease = str(uuid4())
            job.status, job.lease_token = "processing", lease
            job.lease_expires_at = int(time.time() + self.analyst.timeout) + 10
            job.attempt_count += 1
            job.model = self.analyst.provider.model
            record = db.get(ResultFactsRecord, rid)
            try:
                handler = registry.get(db.get(Game, room.game_id).game_mode)
                facts = handler.facts_model.model_validate(
                    record.data if record else None
                )
            except ValidationError:
                job.status, job.error_code = "failed", "invalid_facts"
                room.status = "FINISHED"
                room.version += 1
                return (None, None, service.snapshot(db, room), job.attempt_count)
            return (lease, facts, None, job.attempt_count)

    def complete(self, rid, lease, result, response, error, elapsed):
        with service.transaction(self.factory) as db:
            room = service.room_for(db, rid, lock=True)
            job = analysis_for(db, rid)
            if not job or job.status != "processing" or job.lease_token != lease:
                return None
            job.status = "failed" if error else "completed"
            job.error_code = error
            job.latency_ms = elapsed
            job.lease_token = job.lease_expires_at = None
            if response is not None:
                job.model = response.model
                job.input_tokens = response.input_tokens
                job.output_tokens = response.output_tokens
            if result is not None:
                data = result.model_dump()
                for key in (
                    "group_summary",
                    "participant_results",
                    "interesting_findings",
                    "share_text",
                    "share_evidence_ids",
                ):
                    setattr(job, key, data[key])
                job.model = response.model
                job.input_tokens = response.input_tokens
                job.output_tokens = response.output_tokens
            room.status = "FINISHED"
            room.version += 1
            return service.snapshot(db, room)

    async def run(self, rid):
        claimed = await asyncio.to_thread(self.claim, rid)
        if not claimed:
            return
        lease, facts, recovered, attempt_count = claimed
        if recovered:
            await self.emit(rid, "game_finished", recovered)
            return
        started = time.monotonic()
        result = response = None
        error = None
        validation_reason = None
        cancelled = False
        try:
            if not self.analyst.provider.configured:
                raise ProviderError("not_configured")
            result, response = await self.analyst.analyze(facts)
        except AnalysisValidationError as e:
            response, validation_reason, error = (
                e.response,
                e.reason,
                "validation_failed",
            )
        except InvalidStructuredOutput as e:
            validation_reason = str(e)
            error = "validation_failed"
        except (ValidationError, ValueError):
            error = "validation_failed"
        except (TimeoutError, asyncio.TimeoutError):
            error = "timeout"
        except ProviderError as e:
            error = e.code
        except asyncio.CancelledError:
            error, cancelled = "interrupted", True
        except Exception:  # noqa: BLE001 - persist a safe terminal state for unexpected provider failures
            error = "analysis_failed"
        elapsed = round((time.monotonic() - started) * 1000)
        state = await asyncio.to_thread(
            self.complete, rid, lease, result, response, error, elapsed
        )
        logger.info(
            json.dumps(
                {
                    "room_id": rid,
                    "participant_count": facts.participant_count,
                    "question_count": facts.question_count,
                    "analysis_version": registry.get(
                        facts.game["game_mode"]
                    ).analysis_version,
                    "model": response.model
                    if response
                    else self.analyst.provider.model,
                    "latency_ms": elapsed,
                    "input_tokens": response.input_tokens if response else None,
                    "output_tokens": response.output_tokens if response else None,
                    "status": "failed" if error else "completed",
                    "validation_failed": error == "validation_failed",
                    "retry_count": attempt_count - 1,
                    "error_code": error,
                    "validation_reason": validation_reason,
                    "filtered_statement_count": len(result.corrections)
                    if result
                    else 0,
                    "filtered_statements": result.corrections if result else [],
                },
                ensure_ascii=False,
            )
        )
        if state:
            await self.emit(rid, "game_finished", state)
        if cancelled:
            raise asyncio.CancelledError()
