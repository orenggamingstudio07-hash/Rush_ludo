import { API_BASE_URL } from "../../lib/server-game.js";
import { ludo30xApi } from "./ludo30x-api.js";

export function buildLudo30xWsUrl(tableId, ticket, baseUrl = API_BASE_URL) {
  const cleanBase = String(baseUrl || "http://localhost:8080")
    .replace(/\/$/, "")
    .replace(/^http:/i, "ws:")
    .replace(/^https:/i, "wss:");
  return `${cleanBase}/ws/ludo-30x/tables/${encodeURIComponent(tableId)}?ticket=${encodeURIComponent(ticket)}`;
}

/**
 * Ticket-authenticated LUDO 30X WebSocket connector with automatic reconnect,
 * single-use ticket renewal, heartbeat pings, and clean unmount disposal.
 */
export function connectLudo30xSocket({
  tableId = "main",
  getSessionToken,
  apiClient = ludo30xApi,
  WebSocketCtor = typeof window !== "undefined" ? window.WebSocket : null,
  baseUrl = API_BASE_URL,
  onStatusChange = () => {},
  onEnvelope = () => {},
  onError = () => {},
  pingIntervalMs = 15000,
  maxBackoffMs = 12000,
}) {
  let disposed = false;
  let socket = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let retryCount = 0;

  function clearTimers() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function closeActiveSocket() {
    if (socket) {
      try {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if (socket.readyState === 0 || socket.readyState === 1) {
          socket.close(1000, "client_cleanup");
        }
      } catch {
        // Ignore socket teardown errors
      }
      socket = null;
    }
  }

  function scheduleReconnect() {
    if (disposed) return;
    clearTimers();
    const delay = Math.min(maxBackoffMs, 1000 * Math.pow(1.6, retryCount));
    retryCount += 1;
    onStatusChange("reconnecting");
    reconnectTimer = setTimeout(() => {
      if (!disposed) {
        connectOnce();
      }
    }, Math.round(delay));
  }

  async function connectOnce() {
    if (disposed) return;
    if (typeof WebSocketCtor !== "function") {
      onStatusChange("disconnected");
      return;
    }

    const sessionToken = typeof getSessionToken === "function" ? getSessionToken() : null;
    if (!sessionToken) {
      onStatusChange("disconnected");
      return;
    }

    clearTimers();
    closeActiveSocket();
    onStatusChange(retryCount === 0 ? "connecting" : "reconnecting");

    let ticketPayload;
    try {
      ticketPayload = await apiClient.issueWsTicket(sessionToken);
    } catch (err) {
      if (disposed) return;
      onError(err);
      // Do not spin infinitely if table is disabled or auth permanently expired
      if (err?.status === 401 || err?.status === 423 || err?.status === 503) {
        onStatusChange("disconnected");
        return;
      }
      scheduleReconnect();
      return;
    }

    if (disposed || !ticketPayload?.ticket) return;

    const wsUrl = buildLudo30xWsUrl(tableId, ticketPayload.ticket, baseUrl);
    const ws = new WebSocketCtor(wsUrl);
    socket = ws;

    ws.onopen = () => {
      if (disposed) {
        ws.close(1000, "disposed");
        return;
      }
      retryCount = 0;
      onStatusChange("connected");
      pingTimer = setInterval(() => {
        if (ws.readyState === 1) {
          try {
            ws.send(JSON.stringify({ type: "ping" }));
          } catch {
            // Let onclose handle reconnect
          }
        }
      }, pingIntervalMs);
    };

    ws.onmessage = (event) => {
      if (disposed) return;
      try {
        const envelope = JSON.parse(event.data);
        if (envelope?.type === "pong") {
          return;
        }
        onEnvelope(envelope);
      } catch {
        // Ignore malformed non-JSON frame
      }
    };

    ws.onerror = () => {
      if (disposed) return;
      onError(new Error("WebSocket connection error."));
    };

    ws.onclose = () => {
      clearTimers();
      if (socket === ws) {
        socket = null;
      }
      if (disposed) {
        onStatusChange("disconnected");
        return;
      }
      scheduleReconnect();
    };
  }

  connectOnce();

  return {
    requestResync() {
      if (socket && socket.readyState === 1) {
        try {
          socket.send(JSON.stringify({ type: "resync" }));
          return true;
        } catch {
          return false;
        }
      }
      return false;
    },
    reconnectNow() {
      retryCount = 0;
      connectOnce();
    },
    disconnect() {
      disposed = true;
      clearTimers();
      closeActiveSocket();
      onStatusChange("disconnected");
    },
  };
}
