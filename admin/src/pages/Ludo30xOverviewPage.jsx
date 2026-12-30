import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import { fetchLudo30xLiveState, fetchLudo30xProfitLossSummary } from "../api/ludo30x";
import { formatDate } from "../utils/format";

function formatCoins(value) {
  return `${Math.trunc(Number(value || 0)).toLocaleString("en-IN")} Coins`;
}

export const Ludo30xOverviewPage = forwardRef(function Ludo30xOverviewPage({ role = "VIEWER" }, ref) {
  const [live, setLive] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [autoPoll, setAutoPoll] = useState(true);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const canSeePnl = role !== "VIEWER";
      const [liveRes, pnlRes] = await Promise.all([
        fetchLudo30xLiveState("main"),
        canSeePnl ? fetchLudo30xProfitLossSummary({ tableId: "main" }) : Promise.resolve(null),
      ]);
      setLive(liveRes);
      setSummary(pnlRes);
    } catch (err) {
      setError(err.message || "Failed to load LUDO 30X live monitor.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [role]);

  useImperativeHandle(ref, () => ({
    refresh: () => loadData({ silent: true }),
  }), [loadData]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!autoPoll) return undefined;
    const id = setInterval(() => {
      void loadData({ silent: true });
    }, 5000);
    return () => clearInterval(id);
  }, [autoPoll, loadData]);

  if (loading && !live) {
    return (
      <div className="rounded-2xl border border-[var(--color-line)] bg-white p-10 text-center text-sm text-[var(--color-muted)]">
        Loading LUDO 30X live table monitor…
      </div>
    );
  }

  const utilization = Number(live?.exposure?.utilizationPercent || 0);
  const utilizationColor =
    utilization >= 90 ? "bg-rose-600" : utilization >= 70 ? "bg-amber-500" : "bg-[var(--accent)]";
  const round = live?.currentRound;

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[1.75rem] font-extrabold tracking-tight text-[var(--color-ink)]">
            LUDO 30X · Live Overview
          </h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            Guest / Local-Coin table telemetry, active pot exposure, and Model 1 settlement health.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] shadow-sm">
          <input
            type="checkbox"
            checked={autoPoll}
            onChange={(e) => setAutoPoll(e.target.checked)}
          />
          Auto-refresh (5s)
        </label>
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--color-line)] bg-white px-5 py-3.5 shadow-[var(--shadow-card)]">
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            live?.configEnabled
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {live?.configEnabled ? "Table ENABLED" : "Table DISABLED (Safe Default)"}
        </span>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
          External Operator Settlement: {live?.operatorSettlementEnabled ? "ENABLED" : "DISABLED (Q4 Locked)"}
        </span>
        <span className="ml-auto text-xs text-[var(--color-muted)]">
          Synced {formatDate(live?.serverTime)}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">Active Round</p>
          <p className="mt-2 text-2xl font-extrabold">{round ? `#${round.roundNumber}` : "Idle"}</p>
          <p className="mt-1 text-xs text-[var(--color-muted)]">{round ? round.status : "No active rounds yet"}</p>
        </div>
        <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">Seated / Auto Roll</p>
          <p className="mt-2 text-2xl font-extrabold">
            {live?.activePlayersCount ?? 0} / {live?.activeAutoRollPlansCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-[var(--color-muted)]">Active participants &amp; Auto Roll plans</p>
        </div>
        <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">Current Round Pot</p>
          <p className="mt-2 text-2xl font-extrabold text-[var(--accent)]">
            {formatCoins(round?.totalStakeCoins || 0)}
          </p>
          <p className="mt-1 text-xs text-[var(--color-muted)]">{round?.betCount ?? 0} bet slips placed</p>
        </div>
        <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">Observed RTP</p>
          <p className="mt-2 text-2xl font-extrabold">
            {summary ? `${summary.totals.observedRtpPercent.toFixed(2)}%` : "Restricted"}
          </p>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            {summary ? `Baseline 95.35% (${summary.totals.roundsCompleted} rounds)` : "Requires FINANCE / OPS"}
          </p>
        </div>
      </div>

      {/* Worst-case Exposure & 4-Zone Breakdown */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-[var(--shadow-card)]">
          <h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-[var(--color-ink)]">
            Worst-Case Table Exposure
          </h3>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Worst candidate winning zone: <strong>{live?.exposure?.worstCaseWinningZone}</strong> (30x winner + 2x vertical + 2x horizontal)
          </p>
          <div className="mt-4 flex items-baseline justify-between">
            <span className="text-2xl font-extrabold text-[var(--color-ink)]">
              {formatCoins(live?.exposure?.worstCaseLiabilityCoins)}
            </span>
            <span className="text-xs font-semibold text-[var(--color-muted)]">
              Cap: {formatCoins(live?.exposure?.maxTableExposureCoins)} ({utilization}%)
            </span>
          </div>
          <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all duration-300 ${utilizationColor}`}
              style={{ width: `${Math.min(100, utilization)}%` }}
            />
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-[var(--shadow-card)]">
          <h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-[var(--color-ink)]">
            Active Round Zone Totals
          </h3>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {["RED", "GREEN", "BLUE", "YELLOW"].map((color) => (
              <div key={color} className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <span className="text-[11px] font-bold uppercase text-[var(--color-muted)]">{color}</span>
                <p className="mt-1 text-base font-extrabold text-[var(--color-ink)]">
                  {formatCoins(round?.colorTotalsCoins?.[color] || 0)}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
});
