"use client";

import { CoinChipIcon } from "@/app/components/shared/header-bar";
import { formatCoins } from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xWalletCard({
  walletBalance = null,
  loading = false,
  feedback = null, // { tone: "positive" | "debit" | "info", message: string }
  minBet = 10,
  maxBetPerColor = 10000,
  maxTotalBetPerRound = 25000,
}) {
  return (
    <section className="l30x-card" aria-label="Guest Local Coin Wallet">
      <div className="l30x-wallet-card">
        <div className="l30x-wallet-balance-group">
          <span className="l30x-wallet-caption">Available Balance (Guest Coins)</span>
          <div className="l30x-wallet-amount">
            <CoinChipIcon className="l30x-coin-icon" />
            <span>
              {loading && walletBalance === null
                ? "Loading..."
                : walletBalance === null
                  ? "—"
                  : `${formatCoins(walletBalance)} coins`}
            </span>
          </div>
        </div>

        <div style={{ textAlign: "right", fontSize: "0.7rem", color: "#b7d7c9", lineHeight: 1.4 }}>
          <div>Limits: {formatCoins(minBet)}–{formatCoins(maxBetPerColor)} / zone</div>
          <div>Round Cap: {formatCoins(maxTotalBetPerRound)} · Max Pay: 3,00,000</div>
        </div>
      </div>

      {feedback?.message ? (
        <div
          className={`l30x-wallet-feedback ${
            feedback.tone === "positive"
              ? "is-positive"
              : feedback.tone === "debit"
                ? "is-debit"
                : ""
          }`.trim()}
          style={{ marginTop: "0.5rem" }}
          role="status"
        >
          {feedback.message}
        </div>
      ) : null}
    </section>
  );
}
