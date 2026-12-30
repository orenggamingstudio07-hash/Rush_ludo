import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import {
  fetchLudo30xBets,
  fetchLudo30xRoundDetail,
  fetchLudo30xRounds,
} from "../api/ludo30x";
import { Ludo30xRoundDetailModal } from "../components/ludo30x/Ludo30xRoundDetailModal";
import { formatDate } from "../utils/format";

function formatCoins(value) {
  return `${Math.trunc(Number(value || 0)).toLocaleString("en-IN")} Coins`;
}

export const Ludo30xRoundsPage = forwardRef(function Ludo30xRoundsPage(_props, ref) {
  const [tab, setTab] = useState("rounds");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [crownOnly, setCrownOnly] = useState(false);
  const [userIdFilter, setUserIdFilter] = useState("");
  const [roundsData, setRoundsData] = useState({ data: [], pagination: { page: 1, totalPages: 1 } });
  const [betsData, setBetsData] = useState({ data: [], pagination: { page: 1, totalPages: 1 } });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadTab = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      if (tab === "rounds") {
        const res = await fetchLudo30xRounds({
          tableId: "main",
          status: statusFilter,
          crownOnly: crownOnly ? "true" : undefined,
          page,
          limit: 20,
        });
        setRoundsData(res);
      } else {
        const res = await fetchLudo30xBets({
          tableId: "main",
          status: statusFilter,
          userId: userIdFilter.trim() || undefined,
          page,
          limit: 20,
        });
        setBetsData(res);
      }
    } catch (err) {
      setError(err.message || "Failed to load LUDO 30X records.");
    } finally {
      setLoading(false);
    }
  }, [tab, statusFilter, crownOnly, userIdFilter]);

  useImperativeHandle(ref, () => ({
    refresh: () => loadTab(tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page),
  }), [loadTab, tab, roundsData.pagination.page, betsData.pagination.page]);

  useEffect(() => {
    void loadTab(1);
  }, [loadTab]);

  const openRoundModal = async (roundId) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetchLudo30xRoundDetail(roundId);
      setDetail(res);
    } catch (err) {
      setError(err.message || "Failed to inspect round.");
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h2 className="text-[1.75rem] font-extrabold tracking-tight text-[var(--color-ink)]">
          LUDO 30X · Rounds &amp; Bet Slips
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Inspect dice outcomes, Crown 30X triggers, RNG hashes, and individual capped bet settlements.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 rounded-xl bg-white p-1 shadow-[var(--shadow-card)] ring-1 ring-[var(--color-line)]">
          {[
            ["rounds", "Rounds"],
            ["bets", "All Bet Slips"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setStatusFilter("ALL");
                setTab(id);
              }}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                tab === id ? "bg-[var(--accent)] text-white" : "text-[var(--color-muted)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-xs font-semibold"
          >
            <option value="ALL">All Statuses</option>
            {tab === "rounds" ? (
              <>
                <option value="BETTING_OPEN">BETTING_OPEN</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="VOIDED">VOIDED</option>
              </>
            ) : (
              <>
                <option value="PLACED">PLACED</option>
                <option value="SETTLED">SETTLED</option>
                <option value="VOID_REFUNDED">VOID_REFUNDED</option>
              </>
            )}
          </select>

          {tab === "rounds" ? (
            <label className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-xs font-semibold">
              <input type="checkbox" checked={crownOnly} onChange={(e) => setCrownOnly(e.target.checked)} />
              Crown 30X Only
            </label>
          ) : (
            <input
              type="text"
              placeholder="Filter User ID…"
              value={userIdFilter}
              onChange={(e) => setUserIdFilter(e.target.value)}
              className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-2 text-xs"
            />
          )}
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">{error}</div>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[var(--color-line)] bg-white shadow-[var(--shadow-card)]">
        {loading ? (
          <p className="p-8 text-center text-sm text-[var(--color-muted)]">Loading…</p>
        ) : tab === "rounds" ? (
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
              <tr>
                <th className="px-4 py-3">Round #</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Bets / Players</th>
                <th className="px-4 py-3">Handle</th>
                <th className="px-4 py-3">Payout</th>
                <th className="px-4 py-3">House Net</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {roundsData.data.length === 0 ? (
                <tr><td colSpan={9} className="p-8 text-center text-[var(--color-muted)]">No rounds match filters.</td></tr>
              ) : roundsData.data.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 font-bold">#{r.roundNumber}</td>
                  <td className="px-4 py-3 font-semibold">{r.status}</td>
                  <td className="px-4 py-3">
                    {r.winningZone ? `${r.winningZone} (${r.dice1}+${r.dice2})` : "—"} {r.crownTriggered ? "👑" : ""}
                  </td>
                  <td className="px-4 py-3">{r.betCount} / {r.playerCount}</td>
                  <td className="px-4 py-3 font-semibold">{formatCoins(r.totalStakeCoins)}</td>
                  <td className="px-4 py-3">{formatCoins(r.totalPayoutCoins)}</td>
                  <td className={`px-4 py-3 font-bold ${r.houseNetProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                    {r.houseNetProfitCoins > 0 ? "+" : ""}{Number(r.houseNetProfitCoins).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 text-[var(--color-muted)]">{formatDate(r.settledAt || r.bettingStartsAt)}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => openRoundModal(r.id)}
                      className="rounded-lg border border-[var(--color-line)] px-2.5 py-1 font-bold text-[var(--accent)] hover:bg-[#f4f7f5]"
                    >
                      Inspect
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
                <th className="px-4 py-3">Round #</th>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">Selections</th>
                <th className="px-4 py-3">Stake</th>
                <th className="px-4 py-3">Payout</th>
                <th className="px-4 py-3">Net P&amp;L</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {betsData.data.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-[var(--color-muted)]">No bet slips found.</td></tr>
              ) : betsData.data.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 font-bold">#{b.roundNumber}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{b.displayName}</div>
                    <div className="font-mono text-[10px] text-[var(--color-muted)]">{b.userId} {b.isAutoRoll ? "· AUTO" : ""}</div>
                  </td>
                  <td className="px-4 py-3">
                    {(b.selections || []).map((s) => `${s.color} ${s.stakeCoins}`).join(" · ")}
                  </td>
                  <td className="px-4 py-3 font-semibold">{formatCoins(b.totalStakeCoins)}</td>
                  <td className="px-4 py-3">
                    {formatCoins(b.totalPayoutCoins)} {b.capApplied ? <span className="rounded bg-amber-100 px-1 text-[10px]">CAP</span> : null}
                  </td>
                  <td className={`px-4 py-3 font-bold ${b.netProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                    {b.netProfitCoins > 0 ? "+" : ""}{Number(b.netProfitCoins).toLocaleString("en-IN")}
                  </td>
                  <td className="px-4 py-3 font-semibold">{b.status}</td>
                  <td className="px-4 py-3 text-[var(--color-muted)]">{formatDate(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {((tab === "rounds" ? roundsData.pagination.totalPages : betsData.pagination.totalPages) > 1) ? (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={(tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page) <= 1}
            onClick={() => loadTab((tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page) - 1)}
            className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs text-[var(--color-muted)]">
            Page {tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page} of{" "}
            {tab === "rounds" ? roundsData.pagination.totalPages : betsData.pagination.totalPages}
          </span>
          <button
            type="button"
            disabled={
              (tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page) >=
              (tab === "rounds" ? roundsData.pagination.totalPages : betsData.pagination.totalPages)
            }
            onClick={() => loadTab((tab === "rounds" ? roundsData.pagination.page : betsData.pagination.page) + 1)}
            className="rounded-xl border border-[var(--color-line)] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}

      <Ludo30xRoundDetailModal
        detail={detail}
        loading={detailLoading}
        onClose={() => {
          setDetail(null);
          setDetailLoading(false);
        }}
      />
    </div>
  );
});
