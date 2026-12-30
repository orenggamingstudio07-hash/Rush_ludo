import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import {
  fetchLudo30xAuditLogs,
  fetchLudo30xAutoRolls,
  fetchLudo30xOutbox,
  stopLudo30xAutoRoll,
} from "../api/ludo30x";
import { formatDate } from "../utils/format";

export const Ludo30xAuditAndOutboxPage = forwardRef(function Ludo30xAuditAndOutboxPage({ role = "VIEWER" }, ref) {
  const canStopAutoRoll = role === "SUPER_ADMIN" || role === "OPS";
  const canViewInternal = role !== "VIEWER";

  const [tab, setTab] = useState("autorolls");
  const [autoRolls, setAutoRolls] = useState([]);
  const [outbox, setOutbox] = useState({ data: [], blockedReason: "", operatorSettlementEnabled: false });
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (tab === "autorolls") {
        const res = await fetchLudo30xAutoRolls({ tableId: "main", page: 1, limit: 30 });
        setAutoRolls(res?.data || []);
      } else if (tab === "outbox") {
        const res = await fetchLudo30xOutbox({ page: 1, limit: 30 });
        setOutbox(res || { data: [] });
      } else {
        const res = await fetchLudo30xAuditLogs({ page: 1, limit: 50 });
        setAuditLogs(res?.data || []);
      }
    } catch (err) {
      setError(err.message || "Failed to load operational records.");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useImperativeHandle(ref, () => ({
    refresh: loadData,
  }), [loadData]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleStopPlan = async (planId) => {
    const reason = window.prompt("Enter mandatory audit reason to stop this Auto Roll plan (min 3 chars):");
    if (!reason || reason.trim().length < 3) return;
    setError("");
    setMessage("");
    try {
      await stopLudo30xAutoRoll(planId, reason.trim());
      setMessage(`Stopped Auto Roll plan ${planId} (STOPPED_ADMIN).`);
      await loadData();
    } catch (err) {
      setError(err.message || "Failed to stop Auto Roll plan.");
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h2 className="text-[1.75rem] font-extrabold tracking-tight text-[var(--color-ink)]">
          LUDO 30X · Auto Roll, Outbox &amp; Audit Logs
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Monitor server Auto Roll plans, dormant Q4 operator outbox, and immutable admin audit logs.
        </p>
      </div>

      <div className="inline-flex gap-1 rounded-xl bg-white p-1 shadow-[var(--shadow-card)] ring-1 ring-[var(--color-line)]">
        <button
          type="button"
          onClick={() => setTab("autorolls")}
          className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "autorolls" ? "bg-[var(--accent)] text-white" : "text-[var(--color-muted)]"}`}
        >
          Auto Roll Plans
        </button>
        {canViewInternal ? (
          <>
            <button
              type="button"
              onClick={() => setTab("outbox")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "outbox" ? "bg-[var(--accent)] text-white" : "text-[var(--color-muted)]"}`}
            >
              Credit Outbox (Q4 Locked)
            </button>
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === "audit" ? "bg-[var(--accent)] text-white" : "text-[var(--color-muted)]"}`}
            >
              Audit Logs
            </button>
          </>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">{error}</div>
      ) : null}
      {message ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-800">{message}</div>
      ) : null}

      {tab === "outbox" ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-xs font-semibold text-amber-900">
          {outbox.blockedReason || "External operator credit dispatch is strictly locked (operatorSettlementEnabled=false). Retry controls remain disabled."}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[var(--color-line)] bg-white shadow-[var(--shadow-card)]">
        {loading ? (
          <p className="p-8 text-center text-sm text-[var(--color-muted)]">Loading…</p>
        ) : tab === "autorolls" ? (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">Plan ID</th>
                <th className="px-4 py-3">User ID</th>
                <th className="px-4 py-3">Selections</th>
                <th className="px-4 py-3">Progress</th>
                <th className="px-4 py-3">Net P&amp;L</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {autoRolls.length === 0 ? (
                <tr><td colSpan={7} className="p-8 text-center text-[var(--color-muted)]">No Auto Roll plans recorded.</td></tr>
              ) : autoRolls.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-mono text-[11px]">{p.id}</td>
                  <td className="px-4 py-3 font-mono text-[11px]">{p.userId}</td>
                  <td className="px-4 py-3">{(p.selections || []).map((s) => `${s.color} ${s.stakeCoins}`).join(" · ")}</td>
                  <td className="px-4 py-3">{p.executedRounds} done · {p.remainingRounds} left</td>
                  <td className="px-4 py-3 font-semibold">{p.cumulativeNetProfitCoins} Coins</td>
                  <td className="px-4 py-3 font-bold">{p.status}</td>
                  <td className="px-4 py-3">
                    {canStopAutoRoll && p.status === "ACTIVE" ? (
                      <button
                        type="button"
                        onClick={() => handleStopPlan(p.id)}
                        className="rounded-lg bg-rose-600 px-3 py-1 font-bold text-white hover:bg-rose-700"
                      >
                        Stop Plan
                      </button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === "outbox" ? (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">Outbox ID</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Retry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {(outbox.data || []).length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-[var(--color-muted)]">Credit outbox is empty (Guest / Local-Coin mode).</td></tr>
              ) : outbox.data.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-4 py-3 font-mono text-[11px]">{entry.id}</td>
                  <td className="px-4 py-3 font-semibold">{entry.txType}</td>
                  <td className="px-4 py-3">{entry.amountCoins} Coins</td>
                  <td className="px-4 py-3 font-bold">{entry.status}</td>
                  <td className="px-4 py-3">
                    <button type="button" disabled title="Locked by Q4" className="rounded-lg bg-slate-200 px-2.5 py-1 text-slate-500">
                      Locked (Q4)
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Admin</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {auditLogs.length === 0 ? (
                <tr><td colSpan={5} className="p-8 text-center text-[var(--color-muted)]">No admin audit logs recorded yet.</td></tr>
              ) : auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-4 py-3 text-[var(--color-muted)]">{formatDate(log.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{log.adminEmail}</div>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold">{log.role}</span>
                  </td>
                  <td className="px-4 py-3 font-bold">{log.action}</td>
                  <td className="px-4 py-3 font-mono text-[11px]">{log.targetType}:{log.targetId}</td>
                  <td className="px-4 py-3">{log.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
});
