"use client";

export function Ludo30xLoadingState({ message = "Joining LUDO 30X table..." }) {
  return (
    <section className="l30x-card" aria-busy="true" aria-live="polite" style={{ textAlign: "center", padding: "2rem 1rem" }}>
      <p className="l30x-card-title" style={{ marginBottom: "0.45rem" }}>LUDO 30X</p>
      <p style={{ margin: 0, color: "#b7d7c9", fontSize: "0.9rem" }}>{message}</p>
    </section>
  );
}

export function Ludo30xErrorState({
  title = "Unable to load LUDO 30X",
  message,
  onRetry = null,
  onBack = null,
}) {
  return (
    <section className="l30x-card" role="alert" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
      <h2 className="l30x-card-title" style={{ color: "#fecaca" }}>{title}</h2>
      <p style={{ margin: 0, fontSize: "0.86rem", color: "#fde8e8" }}>
        {message || "The LUDO 30X server is currently unreachable."}
      </p>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {onRetry ? (
          <button type="button" className="l30x-primary-btn" onClick={onRetry}>
            Retry
          </button>
        ) : null}
        {onBack ? (
          <button type="button" className="l30x-secondary-btn" onClick={onBack}>
            Back to Rush Ludo
          </button>
        ) : null}
      </div>
    </section>
  );
}

export function Ludo30xDisabledState({
  reason = "LUDO 30X is currently disabled on this server.",
  onRetry = null,
}) {
  return (
    <section className="l30x-card" role="status" style={{ display: "flex", flexDirection: "column", gap: "0.75rem", padding: "1.4rem 1rem" }}>
      <h2 className="l30x-card-title">LUDO 30X Unavailable</h2>
      <p style={{ margin: 0, fontSize: "0.88rem", color: "#d7eee4", lineHeight: 1.45 }}>
        {reason}
      </p>
      <p style={{ margin: 0, fontSize: "0.76rem", color: "#9dc5b5" }}>
        Guest / local-coin gameplay activates only when the server table configuration is enabled (`app.ludo30x.enabled=true` / config active).
      </p>
      {onRetry ? (
        <div>
          <button type="button" className="l30x-secondary-btn" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function Ludo30xEmptyState({ message }) {
  return (
    <div style={{ padding: "1rem 0.5rem", textAlign: "center", fontSize: "0.8rem", color: "#9ec4b5" }}>
      {message}
    </div>
  );
}
