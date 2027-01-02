"use client";

export function Ludo30xRulesModal({ open = false, onClose = () => {} }) {
  if (!open) {
    return null;
  }

  return (
    <div
      className="l30x-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="How to Play LUDO 30X"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="l30x-modal-card l30x-rules-modal">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <div>
            <h2 className="l30x-card-title" style={{ fontSize: "0.98rem" }}>
              How to Play LUDO 30X
            </h2>
            <p style={{ margin: "0.18rem 0 0", fontSize: "0.74rem", color: "#b7d7c9" }}>
              15-second Color + 2-Dice Multiplier Game (Tokens are visual only)
            </p>
          </div>
          <button
            type="button"
            className="l30x-secondary-btn"
            style={{ minHeight: "36px", padding: "0 0.7rem" }}
            onClick={onClose}
            aria-label="Close rules"
          >
            ✕
          </button>
        </div>

        <div className="l30x-rules-steps">
          <div className="l30x-rules-step">
            <span className="l30x-step-num">1</span>
            <div>
              <strong>Pick a Chip</strong>
              <p>Choose 10, 50, 100, 500, 1,000, or 5,000 coins.</p>
            </div>
          </div>
          <div className="l30x-rules-step">
            <span className="l30x-step-num">2</span>
            <div>
              <strong>Tap One or More Colors</strong>
              <p>Tap RED, GREEN, BLUE, or YELLOW on the board corners or in the bet grid.</p>
            </div>
          </div>
          <div className="l30x-rules-step">
            <span className="l30x-step-num">3</span>
            <div>
              <strong>Confirm Place Bet Before 0s</strong>
              <p>Server selects 1 Winning Color and rolls 2 fair dice when the timer locks.</p>
            </div>
          </div>
        </div>

        <div className="l30x-rules-section">
          <h3 className="l30x-card-title" style={{ fontSize: "0.76rem", marginBottom: "0.4rem" }}>
            How Payout Multipliers Work
          </h3>

          <div className="l30x-rules-grid">
            <div className="l30x-rule-row is-crown">
              <div>
                <strong>👑 Same Color + 6 &amp; 6</strong>
                <span>Your color wins &amp; dice show 6 + 6</span>
              </div>
              <span className="l30x-rule-mult">30X</span>
            </div>

            <div className="l30x-rule-row">
              <div>
                <strong>🎯 Same Color Wins</strong>
                <span>Doubles (1+1 to 5+5) or sum 8–11 → 2.0x · Sum 3–7 → 1.1x</span>
              </div>
              <span className="l30x-rule-mult">1.1x – 2.0x</span>
            </div>

            <div className="l30x-rule-row">
              <div>
                <strong>🟩 Top / Bottom Neighbor</strong>
                <span>RED ↔ GREEN or BLUE ↔ YELLOW · Sum 2/12: 2.0x · 9–11: 1.1x · 6/8: ⭐ 1.0x back</span>
              </div>
              <span className="l30x-rule-mult">0x – 2.0x</span>
            </div>

            <div className="l30x-rule-row">
              <div>
                <strong>⬜ Left / Right Neighbor</strong>
                <span>RED ↔ BLUE or GREEN ↔ YELLOW · Sum 11–12: 2.0x · 9–10: 1.1x · 7–8: 0.9x · 4–6: 0.5x</span>
              </div>
              <span className="l30x-rule-mult">0x – 2.0x</span>
            </div>

            <div className="l30x-rule-row">
              <div>
                <strong>↘ Opposite Diagonal Corner</strong>
                <span>RED ↔ YELLOW or GREEN ↔ BLUE does not score</span>
              </div>
              <span className="l30x-rule-mult" style={{ color: "#fca5a5" }}>0x</span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: "0.72rem", color: "#b7d7c9", lineHeight: 1.4 }}>
          • Example: ₹100 on <strong>RED</strong>, Winning Zone = <strong>RED</strong>, Dice = <strong>6 + 6</strong> → Payout = <strong>3,000 coins</strong>.
          <br />• Gold Star (⭐) = <strong>1.0x</strong> full stake returned (0 net profit). Combined max payout cap: <strong>3,00,000 coins</strong>.
        </div>

        <button type="button" className="l30x-primary-btn" onClick={onClose}>
          Got It, Let&apos;s Play
        </button>
      </div>
    </div>
  );
}
