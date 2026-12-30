import { formatDate } from "../../utils/format";

function formatCoins(value) {
  return `${Math.trunc(Number(value || 0)).toLocaleString("en-IN")} Coins`;
}

export function Ludo30xRoundDetailModal({ detail, loading, onClose }) {
  if (!detail && !loading) return null;
  const round = detail?.round;
  const bets = detail?.bets || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f2a20]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="LUDO 30X Round Detail"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--color-line)] pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">
              LUDO 30X · Round Audit
            </p>
            <h3 className="mt-1 text-xl font-extrabold text-[var(--color-ink)]">
              {round ? `Round #${round.roundNumber} (${round.status})` : "Loading round…"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--color-line)] px-3 py-1.5 text-xs font-bold text-[var(--color-ink)] hover:bg-[#f4f7f5]"
          >
            Close
          </button>
        </div>

        {loading && !round ? (
          <p className="py-10 text-center text-sm text-[var(--color-muted)]">Loading round details…</p>
        ) : round ? (
          <div className="mt-5 space-y-5">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Outcome</p>
                <p className="mt-1 text-base font-extrabold text-[var(--color-ink)]">
                  {round.winningZone || "Pending"} {round.crownTriggered ? "👑 30X" : ""}
                </p>
                <p className="text-xs text-[var(--color-muted)]">
                  {round.dice1 ? `Dice: ${round.dice1} + ${round.dice2} = ${round.diceSum}` : "Not rolled"}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Total Handle</p>
                <p className="mt-1 text-base font-extrabold">{formatCoins(round.totalStakeCoins)}</p>
                <p className="text-xs text-[var(--color-muted)]">{round.betCount} bets · {round.playerCount} players</p>
              </div>
              <div className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">Gross Payout</p>
                <p className="mt-1 text-base font-extrabold">{formatCoins(round.totalPayoutCoins)}</p>
                <p className="text-xs text-[var(--color-muted)]">Settled {formatDate(round.settledAt)}</p>
              </div>
              <div className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">House Net Profit</p>
                <p className={`mt-1 text-base font-extrabold ${round.houseNetProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                  {round.houseNetProfitCoins > 0 ? "+" : ""}{formatCoins(round.houseNetProfitCoins)}
                </p>
                <p className="text-xs text-[var(--color-muted)]">Config v{round.configVersion}</p>
              </div>
            </div>

            {round.rngAuditHash ? (
              <div className="rounded-xl border border-[var(--color-line)] bg-[#f8faf9] p-3">
                <p className="text-[11px] font-bold uppercase text-[var(--color-muted)]">RNG Audit SHA-256 Digest</p>
                <p className="mt-1 break-all font-mono text-xs text-[var(--color-ink)]">{round.rngAuditHash}</p>
              </div>
            ) : null}

            <div>
              <h4 className="mb-2 text-sm font-bold text-[var(--color-ink)]">
                Bet Slips ({bets.length})
              </h4>
              {bets.length === 0 ? (
                <p className="rounded-xl border border-[var(--color-line)] p-4 text-center text-sm text-[var(--color-muted)]">
                  No bets placed on this round.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--color-line)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
                      <tr>
                        <th className="px-3 py-2.5">Player</th>
                        <th className="px-3 py-2.5">Selections</th>
                        <th className="px-3 py-2.5">Stake</th>
                        <th className="px-3 py-2.5">Uncapped</th>
                        <th className="px-3 py-2.5">Paid</th>
                        <th className="px-3 py-2.5">Net</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-line)]">
                      {bets.map((b) => (
                        <tr key={b.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-[var(--color-ink)]">{b.displayName}</div>
                            <div className="font-mono text-[10px] text-[var(--color-muted)]">
                              {b.userId} {b.isAutoRoll ? "· AUTO" : ""}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            {(b.selections || []).map((s) => (
                              <div key={s.color}>
                                {s.color}: {Number(s.stakeCoins).toLocaleString("en-IN")}
                                {s.multiplierBps !== null && s.multiplierBps !== undefined
                                  ? ` (${(s.multiplierBps / 10000).toFixed(1)}x)`
                                  : ""}
                              </div>
                            ))}
                          </td>
                          <td className="px-3 py-2.5 font-semibold">{formatCoins(b.totalStakeCoins)}</td>
                          <td className="px-3 py-2.5">{formatCoins(b.uncappedTotalPayoutCoins)}</td>
                          <td className="px-3 py-2.5 font-semibold">
                            {formatCoins(b.totalPayoutCoins)}
                            {b.capApplied ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">300k Cap</span> : null}
                          </td>
                          <td className={`px-3 py-2.5 font-bold ${b.netProfitCoins >= 0 ? "text-[var(--accent)]" : "text-rose-600"}`}>
                            {b.netProfitCoins > 0 ? "+" : ""}{Number(b.netProfitCoins).toLocaleString("en-IN")}
                          </td>
                          <td className="px-3 py-2.5 font-semibold">{b.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
