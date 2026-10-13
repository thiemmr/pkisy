import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  ApiError,
  clearToken,
  getToken,
  messageOf,
  Room,
  roomApi,
} from "./api";

export function useRoom(id: string) {
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const alive = useRef(true);
  const currentId = useRef(id);
  currentId.current = id;
  const accept = useCallback((state: Room) => {
    // A guest refresh started before joining can finish after the authenticated
    // join response. Never let that public snapshot erase the new identity.
    if (
      alive.current &&
      state.id === currentId.current &&
      (!getToken(state.id) || state.me)
    ) {
      setRoom((previous) =>
        previous?.id === state.id &&
        previous.me &&
        !state.me &&
        state.participants.some((p) => p.id === previous.me!.id)
          ? previous
          : !previous ||
              previous.id !== state.id ||
              previous.version <= state.version
            ? state
            : previous,
      );
    }
  }, []);
  const refresh = useCallback(async () => {
    try {
      let state: Room;
      try {
        state = await api<Room>(roomApi(id), "GET", undefined, id);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearToken(id);
          state = await api<Room>(roomApi(id));
        } else throw e;
      }
      accept(state);
      if (alive.current && currentId.current === id) setError("");
    } catch (e) {
      if (alive.current && currentId.current === id) setError(messageOf(e));
    }
  }, [id, accept]);

  useEffect(() => {
    alive.current = true;
    setRoom(null);
    let disposed = false;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const connect = () => {
      if (disposed) return;
      ws = new WebSocket(
        `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws/rooms/${id}`,
      );
      ws.onopen = () => {
        attempt = 0;
        setConnected(true);
        void refresh();
      };
      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type !== "pong") void refresh();
      };
      ws.onclose = () => {
        if (!disposed) {
          setConnected(false);
          retry = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 10000));
        }
      };
      ws.onerror = () => ws?.close();
    };
    void refresh();
    connect();
    const heartbeat = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
      void refresh();
    }, 10000);
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    return () => {
      disposed = true;
      alive.current = false;
      clearTimeout(retry);
      clearInterval(heartbeat);
      ws?.close();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
    };
  }, [id, refresh]);
  return { room, error, connected, refresh, accept };
}
