import { getAdminToken } from "./authStorage";

const LUDO30X_ADMIN_BASE =
  import.meta.env.VITE_LUDO30X_ADMIN_API_BASE_URL || "/api/v1/admin/ludo-30x";

function authHeaders(extra = {}) {
  const token = getAdminToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

async function parseApiError(response) {
  let message = `Request failed with status ${response.status}`;
  let code = "REQUEST_FAILED";
  try {
    const body = await response.json();
    message = body?.error?.message || body?.message || message;
    code = body?.error?.code || code;
  } catch {
    // keep default
  }
  const error = new Error(message);
  error.status = response.status;
  error.code = code;
  return error;
}

async function ludo30xRequest(path, params = {}, options = {}) {
  const url = new URL(`${LUDO30X_ADMIN_BASE}${path}`, window.location.origin);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "" && value !== "ALL") {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    ...options,
    headers: authHeaders({
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    }),
  });

  if (!response.ok) {
    throw await parseApiError(response);
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

export function fetchLudo30xConfig(tableId = "main") {
  return ludo30xRequest("/config", { tableId });
}

export function fetchLudo30xConfigVersions(tableId = "main", page = 1, limit = 15) {
  return ludo30xRequest("/config/versions", { tableId, page, limit });
}

export function updateLudo30xConfig(payload) {
  return ludo30xRequest("/config", {}, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function fetchLudo30xLiveState(tableId = "main") {
  return ludo30xRequest("/live", { tableId });
}

export function fetchLudo30xRounds(params = {}) {
  return ludo30xRequest("/rounds", params);
}

export function fetchLudo30xRoundDetail(roundId) {
  return ludo30xRequest(`/rounds/${encodeURIComponent(roundId)}`);
}

export function fetchLudo30xBets(params = {}) {
  return ludo30xRequest("/bets", params);
}

export function fetchLudo30xProfitLossSummary(params = {}) {
  return ludo30xRequest("/profit-loss/summary", params);
}

export function fetchLudo30xAutoRolls(params = {}) {
  return ludo30xRequest("/auto-rolls", params);
}

export function stopLudo30xAutoRoll(planId, reason) {
  return ludo30xRequest(`/auto-rolls/${encodeURIComponent(planId)}/stop`, {}, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function fetchLudo30xOutbox(params = {}) {
  return ludo30xRequest("/outbox", params);
}

export function retryLudo30xOutboxEntry(id, tableId = "main") {
  return ludo30xRequest(`/outbox/${encodeURIComponent(id)}/retry`, { tableId }, {
    method: "POST",
  });
}

export function fetchLudo30xAuditLogs(params = {}) {
  return ludo30xRequest("/audit-logs", params);
}

export async function downloadLudo30xCsv({ type = "pnl", tableId = "main", from = "", to = "", operatorId = "all" } = {}) {
  const url = new URL(`${LUDO30X_ADMIN_BASE}/reports/export`, window.location.origin);
  url.searchParams.set("type", type);
  url.searchParams.set("tableId", tableId);
  if (from) url.searchParams.set("from", from);
  if (to) url.searchParams.set("to", to);
  if (operatorId && operatorId !== "all") url.searchParams.set("operatorId", operatorId);

  const response = await fetch(url, { headers: authHeaders() });
  if (!response.ok) {
    throw await parseApiError(response);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `ludo30x-${type}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}
