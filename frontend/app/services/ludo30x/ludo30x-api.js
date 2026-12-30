import { API_BASE_URL } from "../../lib/server-game.js";

export class Ludo30xApiError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = "Ludo30xApiError";
    this.status = details.status ?? 0;
    this.details = details;
  }
}

function buildApiHeaders(sessionToken, hasBody = false) {
  return {
    ...(sessionToken ? { "X-Session-Token": sessionToken } : {}),
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
  };
}

/**
 * Isolated Phase 5 LUDO 30X REST client.
 * Never mutates traditional Rush Ludo endpoints or calls external operator endpoints.
 */
export function createLudo30xApiClient({
  baseUrl = API_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanBaseUrl = String(baseUrl || "").replace(/\/$/, "");

  async function requestJson(path, { method = "GET", sessionToken, body, timeoutMs = 12000, signal } = {}) {
    if (typeof fetchImpl !== "function") {
      throw new Ludo30xApiError("Fetch API is unavailable in this environment.", { status: 0, path, method });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    let response;
    try {
      response = await fetchImpl(`${cleanBaseUrl}${path}`, {
        method,
        headers: buildApiHeaders(sessionToken, body !== undefined),
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onExternalAbort);
      const isAbort = err?.name === "AbortError";
      throw new Ludo30xApiError(
        isAbort
          ? "Request timed out. Retry safely without duplicating your bet."
          : err?.message || "Unable to reach LUDO 30X server.",
        {
          status: isAbort ? 408 : 0,
          method,
          path,
          isTimeout: isAbort,
          isNetworkError: !isAbort,
        },
      );
    }

    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onExternalAbort);

    if (!response.ok) {
      let message = `Request failed with status ${response.status}.`;
      let errorBody = null;
      try {
        errorBody = await response.json();
        message = errorBody?.message ?? message;
      } catch {
        // Ignore empty or non-JSON error payloads
      }
      throw new Ludo30xApiError(message, {
        status: response.status,
        statusText: response.statusText,
        method,
        path,
        error: errorBody,
      });
    }

    if (response.status === 204) {
      return null;
    }
    return response.json();
  }

  return {
    getConfig(sessionToken, tableId = "main", options = {}) {
      const qs = tableId ? `?tableId=${encodeURIComponent(tableId)}` : "";
      return requestJson(`/api/v1/ludo-30x/config${qs}`, {
        method: "GET",
        sessionToken,
        ...options,
      });
    },

    joinTable(sessionToken, tableId = "main", options = {}) {
      return requestJson(`/api/v1/ludo-30x/tables/${encodeURIComponent(tableId)}/join`, {
        method: "POST",
        sessionToken,
        ...options,
      });
    },

    leaveTable(sessionToken, tableId = "main", options = {}) {
      return requestJson(`/api/v1/ludo-30x/tables/${encodeURIComponent(tableId)}/leave`, {
        method: "POST",
        sessionToken,
        ...options,
      });
    },

    getTableState(sessionToken, tableId = "main", options = {}) {
      return requestJson(`/api/v1/ludo-30x/tables/${encodeURIComponent(tableId)}/state`, {
        method: "GET",
        sessionToken,
        ...options,
      });
    },

    placeBet(sessionToken, roundId, { clientRequestId, selections }, options = {}) {
      return requestJson(`/api/v1/ludo-30x/rounds/${encodeURIComponent(roundId)}/bets`, {
        method: "POST",
        sessionToken,
        body: {
          clientRequestId,
          selections,
        },
        ...options,
      });
    },

    startAutoRoll(sessionToken, tableId = "main", payload, options = {}) {
      return requestJson(`/api/v1/ludo-30x/tables/${encodeURIComponent(tableId)}/auto-roll/start`, {
        method: "POST",
        sessionToken,
        body: payload,
        ...options,
      });
    },

    stopAutoRoll(sessionToken, tableId = "main", options = {}) {
      return requestJson(`/api/v1/ludo-30x/tables/${encodeURIComponent(tableId)}/auto-roll/stop`, {
        method: "POST",
        sessionToken,
        ...options,
      });
    },

    getHistory(sessionToken, { page = 1, limit = 20 } = {}, options = {}) {
      return requestJson(`/api/v1/ludo-30x/history?page=${page}&limit=${limit}`, {
        method: "GET",
        sessionToken,
        ...options,
      });
    },

    issueWsTicket(sessionToken, options = {}) {
      return requestJson("/api/v1/identity/ws-ticket", {
        method: "POST",
        sessionToken,
        ...options,
      });
    },
  };
}

export const ludo30xApi = createLudo30xApiClient();
