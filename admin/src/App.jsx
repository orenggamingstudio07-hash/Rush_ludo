import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchAdminSession,
  loginAdmin,
  logoutAdmin,
} from "./api/client";
import { Sidebar } from "./components/Sidebar";
import { LoginPage } from "./pages/LoginPage";
import { Ludo30xOverviewPage } from "./pages/Ludo30xOverviewPage";
import { Ludo30xConfigPage } from "./pages/Ludo30xConfigPage";
import { Ludo30xRoundsPage } from "./pages/Ludo30xRoundsPage";
import { Ludo30xProfitLossPage } from "./pages/Ludo30xProfitLossPage";
import { Ludo30xAuditAndOutboxPage } from "./pages/Ludo30xAuditAndOutboxPage";

const DEFAULT_PAGE = "ludo30x-overview";

const PAGE_META = {
  "ludo30x-overview": { title: "LUDO 30X · Overview", hint: "Live exposure & table telemetry" },
  "ludo30x-config": { title: "LUDO 30X · Configuration", hint: "Versioned limits & Model 1 lock" },
  "ludo30x-rounds": { title: "LUDO 30X · Rounds & Bets", hint: "Outcomes, RNG hashes & slips" },
  "ludo30x-pnl": { title: "LUDO 30X · Profit & Loss", hint: "Coins GGR, RTP & CSV reports" },
  "ludo30x-ops": { title: "LUDO 30X · Ops & Audit", hint: "Auto Roll, Q4 Outbox & Audit logs" },
};

function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [admin, setAdmin] = useState(null);
  const [activePage, setActivePage] = useState(DEFAULT_PAGE);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const ludo30xPageRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    async function bootstrapAuth() {
      try {
        const session = await fetchAdminSession();
        if (!cancelled) {
          setAdmin(session?.admin || null);
        }
      } catch {
        if (!cancelled) {
          setAdmin(null);
        }
      } finally {
        if (!cancelled) {
          setAuthChecked(true);
        }
      }
    }

    bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async ({ email, password }) => {
    const result = await loginAdmin({ email, password });
    setAdmin(result.admin);
    setActivePage(DEFAULT_PAGE);
    setError("");
  };

  const refreshPage = useCallback(async () => {
    if (refreshing) return;

    setRefreshing(true);
    setError("");

    try {
      await ludo30xPageRef.current?.refresh();
    } catch (loadError) {
      if (loadError.status === 401) {
        setAdmin(null);
        return;
      }
      setError(loadError.message || "Failed to refresh page data.");
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const handleNavigate = (page) => {
    setActivePage(page);
    setError("");
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setAdmin(null);
    setError("");
  };

  const pageMeta = PAGE_META[activePage] || { title: "LUDO 30X Admin", hint: "" };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center text-[var(--color-ink)]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-[var(--color-line)] border-t-[var(--accent)]" />
          <p className="text-sm font-medium text-[var(--color-muted)]">Checking admin session…</p>
        </div>
      </div>
    );
  }

  if (!admin) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <div className="flex min-h-screen text-[var(--color-ink)]">
      <Sidebar
        activePage={activePage}
        onNavigate={handleNavigate}
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        admin={admin}
        onLogout={handleLogout}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-[var(--color-line)]/80 bg-white/80 px-4 py-3.5 backdrop-blur-md sm:px-6">
          <button
            type="button"
            className="rounded-xl border border-[var(--color-line)] bg-white p-2 text-[var(--color-ink)] transition-colors hover:bg-[#f4f7f5] lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--color-muted)]">
              Admin · {pageMeta.hint}
            </p>
            <h1 className="truncate text-base font-bold tracking-tight text-[var(--color-ink)]">
              {pageMeta.title}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshPage}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-line)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] shadow-sm transition-colors hover:bg-[#f4f7f5] disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={`Refresh ${pageMeta.title}`}
            >
              <svg
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden
              >
                <path
                  d="M21 12a9 9 0 1 1-2.64-6.36"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 sm:inline-flex">
              {admin.role || "VIEWER"}
            </span>
            <span className="hidden items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" aria-hidden />
              Live
            </span>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {error ? (
            <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-6 py-4 text-rose-800 shadow-sm animate-fade-up">
              <p className="font-semibold">Something went wrong</p>
              <p className="mt-1 text-sm text-rose-700">{error}</p>
            </div>
          ) : null}

          {activePage === "ludo30x-overview" ? (
            <Ludo30xOverviewPage ref={ludo30xPageRef} role={admin.role || "VIEWER"} />
          ) : null}

          {activePage === "ludo30x-config" ? (
            <Ludo30xConfigPage ref={ludo30xPageRef} role={admin.role || "VIEWER"} />
          ) : null}

          {activePage === "ludo30x-rounds" ? (
            <Ludo30xRoundsPage ref={ludo30xPageRef} />
          ) : null}

          {activePage === "ludo30x-pnl" ? (
            <Ludo30xProfitLossPage ref={ludo30xPageRef} role={admin.role || "VIEWER"} />
          ) : null}

          {activePage === "ludo30x-ops" ? (
            <Ludo30xAuditAndOutboxPage ref={ludo30xPageRef} role={admin.role || "VIEWER"} />
          ) : null}
        </main>
      </div>
    </div>
  );
}

export default App;
