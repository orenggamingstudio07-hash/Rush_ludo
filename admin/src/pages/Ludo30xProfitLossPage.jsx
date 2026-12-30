import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import { downloadLudo30xCsv, fetchLudo30xProfitLossSummary } from "../api/ludo30x";

function formatCoins(value) {
  return `${Math.trunc(Number(value || 0)).toLocaleString("en-IN")} Coins`;
}

export const Ludo30xProfitLossPage = forwardRef(function Ludo30xProfitLossPage({ role = "VIEWER" }, ref) {
  const canExport = role === "SUPER_ADMIN" || role === "FINANCE";
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchLudo30xProfitLossSummary({
        tableId: "main",
        from: dateFrom,
        to: dateTo,
      });
      setSummary(res);
    } catch (err) {
      setError(err.message || "Failed to load LUDO 30X P&L summary.");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useImperativeHandle(ref, () => ({
    refresh: loadSummary,
  }), [loadSummary]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleExport = async (type) => {
    setError("");
    try {
      await downloadLudo30xCsv({ type, tableId: "main", from: dateFrom, to: dateTo });
    } catch (err) {
      setError(err.message || "CSV export failed.");
    }
  };

  const totals = summary?.totals;

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[1.75rem] font-extrabold tracking-tight text-[var(--color-ink)]">
            LUDO 30X · Profit &amp; Loss and RTP
          </h2>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            Aggregated in <strong>Coins (Guest / Local-Coin Mode)</strong> · Timezone: <strong>Asia/Kolkata (IST)</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-xs font-semibold"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-xs font-semibold"
          />
          {canExport ? (
            <button
              type="button"
              onClick={() => handleExport("pnl")}
              className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-white shadow-sm hover:brightness-105"
            >
              Export P&amp;L CSV
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">{error}</div>
      ) : null}

      {loading && !totals ? (
        <div className="rounded-2xl border border-[var(--color-line)] bg-white p-10 text-center text-sm text-[var(--color-muted)]">
          Calculating P&amp;L and observed RTP…
        </div>
      ) : totals ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
              <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Total Handle (Settled)</p>
              <p className="mt-2 text-2xl font-extrabold">{formatCoins(totals.totalStakeCoins)}</p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">{totals.totalBets} bets across {totals.roundsCompleted} rounds</p>
            </div>
            <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
              <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Total Gross Payout</p>
              <p className="mt-2 text-2xl font-extrabold">{formatCoins(totals.totalGrossPayoutCoins)}</p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">Capped slips: {totals.cappedBetsCount} (saved {formatCoins(totals.totalCappedReductionCoins)})</p>
            </div>
            <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
              <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">House Net Profit (GGR)</p>
              <p className={`mt-2 text-2xl font-extrabold ${totals.houseNetProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                {totals.houseNetProfitCoins > 0 ? "+" : ""}{formatCoins(totals.houseNetProfitCoins)}
              </p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">Void refunded: {formatCoins(totals.voidRefundedCoins)}</p>
            </div>
            <div className="rounded-2xl border border-[var(--color-line)] bg-white p-5 shadow-[var(--shadow-card)]">
              <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Observed vs Theoretical RTP</p>
              <p className="mt-2 text-2xl font-extrabold">{totals.observedRtpPercent.toFixed(2)}%</p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Baseline {summary.theoreticalRtpPercent}% · Crown Hits: {totals.crownHits}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-[var(--shadow-card)]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-[var(--color-ink)]">
                Daily Trend (IST)
              </h3>
              {canExport ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleExport("rounds")}
                    className="rounded-lg border border-[var(--color-line)] px-3 py-1 text-xs font-bold hover:bg-[#f4f7f5]"
                  >
                    Rounds CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport("bets")}
                    className="rounded-lg border border-[var(--color-line)] px-3 py-1 text-xs font-bold hover:bg-[#f4f7f5]"
                  >
                    Bets CSV
                  </button>
                </div>
              ) : null}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Date (IST)</th>
                    <th className="px-4 py-2.5">Bets</th>
                    <th className="px-4 py-2.5">Handle</th>
                    <th className="px-4 py-2.5">Gross Payout</th>
                    <th className="px-4 py-2.5">House Net</th>
                    <th className="px-4 py-2.5">Observed RTP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {(summary.dailySeries || []).length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-[var(--color-muted)]">No settled bet activity in range.</td></tr>
                  ) : summary.dailySeries.map((d) => (
                    <tr key={d.dateIst}>
                      <td className="px-4 py-2.5 font-bold">{d.dateIst}</td>
                      <td className="px-4 py-2.5">{d.betsCount}</td>
                      <td className="px-4 py-2.5 font-semibold">{formatCoins(d.totalStakeCoins)}</td>
                      <td className="px-4 py-2.5">{formatCoins(d.totalGrossPayoutCoins)}</td>
                      <td className={`px-4 py-2.5 font-bold ${d.houseNetProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                        {d.houseNetProfitCoins > 0 ? "+" : ""}{Number(d.houseNetProfitCoins).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-2.5">{d.observedRtpPercent.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
});
