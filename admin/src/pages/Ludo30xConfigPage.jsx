import { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from "react";
import {
  fetchLudo30xConfig,
  fetchLudo30xConfigVersions,
  updateLudo30xConfig,
} from "../api/ludo30x";
import { formatDate } from "../utils/format";

export const Ludo30xConfigPage = forwardRef(function Ludo30xConfigPage({ role = "VIEWER" }, ref) {
  const canEdit = role === "SUPER_ADMIN" || role === "OPS";

  const [config, setConfig] = useState(null);
  const [versions, setVersions] = useState([]);
  const [form, setForm] = useState({
    enabled: false,
    minBetCoins: "10",
    maxBetPerColorCoins: "10000",
    maxTotalBetPerRoundCoins: "25000",
    maxPayoutPerBetCoins: "300000",
    maxTableExposureCoins: "5000000",
    chipValuesText: "10, 50, 100, 500, 1000, 5000",
    bettingSeconds: "15",
    rollingMillis: "3000",
    resultPauseMillis: "4000",
    reason: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const applyConfig = useCallback((cfg) => {
    setConfig(cfg);
    setForm((prev) => ({
      ...prev,
      enabled: Boolean(cfg.enabled),
      minBetCoins: String(cfg.minBetCoins),
      maxBetPerColorCoins: String(cfg.maxBetPerColorCoins),
      maxTotalBetPerRoundCoins: String(cfg.maxTotalBetPerRoundCoins),
      maxPayoutPerBetCoins: String(cfg.maxPayoutPerBetCoins),
      maxTableExposureCoins: String(cfg.maxTableExposureCoins),
      chipValuesText: (cfg.chipValuesCoins || []).join(", "),
      bettingSeconds: String(cfg.bettingSeconds),
      rollingMillis: String(cfg.rollingMillis),
      resultPauseMillis: String(cfg.resultPauseMillis),
      reason: "",
    }));
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [activeCfg, versionsPage] = await Promise.all([
        fetchLudo30xConfig("main"),
        fetchLudo30xConfigVersions("main", 1, 10),
      ]);
      applyConfig(activeCfg);
      setVersions(versionsPage?.data || []);
    } catch (err) {
      setError(err.message || "Failed to load LUDO 30X configuration.");
    } finally {
      setLoading(false);
    }
  }, [applyConfig]);

  useImperativeHandle(ref, () => ({
    refresh: loadAll,
  }), [loadAll]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (event) => {
    event.preventDefault();
    if (!canEdit || saving) return;

    const chips = form.chipValuesText
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));

    setSaving(true);
    setError("");
    setMessage("");
    try {
      const updated = await updateLudo30xConfig({
        tableId: "main",
        enabled: form.enabled,
        minBetCoins: Number(form.minBetCoins),
        maxBetPerColorCoins: Number(form.maxBetPerColorCoins),
        maxTotalBetPerRoundCoins: Number(form.maxTotalBetPerRoundCoins),
        maxPayoutPerBetCoins: Number(form.maxPayoutPerBetCoins),
        maxTableExposureCoins: Number(form.maxTableExposureCoins),
        chipValuesCoins: chips,
        bettingSeconds: Number(form.bettingSeconds),
        rollingMillis: Number(form.rollingMillis),
        resultPauseMillis: Number(form.resultPauseMillis),
        reason: form.reason,
      });
      applyConfig(updated);
      setMessage(`Published config v${updated.version} (audit logged).`);
      const vRes = await fetchLudo30xConfigVersions("main", 1, 10);
      setVersions(vRes?.data || []);
    } catch (err) {
      setError(err.message || "Failed to update LUDO 30X configuration.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !config) {
    return (
      <div className="rounded-2xl border border-[var(--color-line)] bg-white p-10 text-center text-sm text-[var(--color-muted)]">
        Loading LUDO 30X configuration…
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div>
        <h2 className="text-[1.75rem] font-extrabold tracking-tight text-[var(--color-ink)]">
          LUDO 30X · Table Configuration
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted)]">
          Versioned coin limits, chip denominations, round timers, and audit-logged enable/disable switch.
        </p>
      </div>

      {!canEdit ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm font-medium text-amber-800">
          Read-only access for role <strong>{role}</strong>. Editing requires <strong>OPS</strong> or <strong>SUPER_ADMIN</strong>.
        </div>
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">
          {error}
        </div>
      ) : null}

      {message ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-semibold text-emerald-800">
          {message}
        </div>
      ) : null}

      <form onSubmit={handleSave} className="space-y-5 rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-line)] pb-4">
          <label className="flex items-center gap-3 text-sm font-bold text-[var(--color-ink)]">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={!canEdit}
              onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
            />
            <span>Enable LUDO 30X Table (`main`)</span>
          </label>
          <span className="text-xs font-semibold text-[var(--color-muted)]">
            Active Version: v{config?.version} · Updated {formatDate(config?.updatedAt)}
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["minBetCoins", "Min Bet (Coins)"],
            ["maxBetPerColorCoins", "Max Bet Per Color"],
            ["maxTotalBetPerRoundCoins", "Max Round Total Bet"],
            ["maxPayoutPerBetCoins", "Max Payout Cap Per Slip"],
            ["maxTableExposureCoins", "Max Table Exposure"],
            ["bettingSeconds", "Betting Window (Seconds)"],
            ["rollingMillis", "Rolling Duration (ms)"],
            ["resultPauseMillis", "Result Pause (ms)"],
          ].map(([key, label]) => (
            <label key={key} className="block text-xs font-bold uppercase text-[var(--color-muted)]">
              {label}
              <input
                type="number"
                disabled={!canEdit}
                value={form[key]}
                onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
                className="mt-1.5 w-full rounded-xl border border-[var(--color-line)] bg-[#f8faf9] px-3 py-2 text-sm font-semibold text-[var(--color-ink)]"
              />
            </label>
          ))}

          <label className="block text-xs font-bold uppercase text-[var(--color-muted)] sm:col-span-2 lg:col-span-1">
            Chip Values (Comma-separated)
            <input
              type="text"
              disabled={!canEdit}
              value={form.chipValuesText}
              onChange={(e) => setForm((p) => ({ ...p, chipValuesText: e.target.value }))}
              className="mt-1.5 w-full rounded-xl border border-[var(--color-line)] bg-[#f8faf9] px-3 py-2 text-sm font-semibold text-[var(--color-ink)]"
            />
          </label>
        </div>

        {/* Read-only Safety & Model 1 Locks */}
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-2">
          <div>
            <p className="font-bold uppercase text-slate-600">External Settlement (Q4 Locked)</p>
            <p className="mt-1 text-slate-700">
              operatorSettlementEnabled: <strong>false</strong> · operatorGameId: <strong>(empty / locked)</strong>
            </p>
          </div>
          <div>
            <p className="font-bold uppercase text-slate-600">Model 1 Multipliers (Immutable)</p>
            <p className="mt-1 text-slate-700">
              Crown: 30.0x · Direct/Vert/Horiz Win: 2.0x / 1.1x · Star: 1.0x · Partial: 0.9x / 0.5x
            </p>
          </div>
        </div>

        {canEdit ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1 text-xs font-bold uppercase text-[var(--color-muted)]">
              Change Reason (Mandatory Audit Log, 3–300 chars)
              <input
                type="text"
                required
                minLength={3}
                maxLength={300}
                placeholder="e.g. Enable staging table for Phase 7 verification"
                value={form.reason}
                onChange={(e) => setForm((p) => ({ ...p, reason: e.target.value }))}
                className="mt-1.5 w-full rounded-xl border border-[var(--color-line)] bg-[#f8faf9] px-3 py-2.5 text-sm font-medium text-[var(--color-ink)]"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[var(--accent)] px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
            >
              {saving ? "Publishing…" : "Publish Config Version"}
            </button>
          </div>
        ) : null}
      </form>

      <section className="rounded-2xl border border-[var(--color-line)] bg-white p-6 shadow-[var(--shadow-card)]">
        <h3 className="mb-3 text-sm font-extrabold uppercase tracking-[0.12em] text-[var(--color-ink)]">
          Config Version History
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f5] text-[11px] uppercase text-[var(--color-muted)]">
              <tr>
                <th className="px-3 py-2.5">Version</th>
                <th className="px-3 py-2.5">Enabled</th>
                <th className="px-3 py-2.5">Betting</th>
                <th className="px-3 py-2.5">Limits</th>
                <th className="px-3 py-2.5">Updated By</th>
                <th className="px-3 py-2.5">Updated At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {versions.map((v) => (
                <tr key={v.id}>
                  <td className="px-3 py-2.5 font-bold">
                    v{v.version} {v.active ? <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800">ACTIVE</span> : null}
                  </td>
                  <td className="px-3 py-2.5">{v.enabled ? "Yes" : "No"}</td>
                  <td className="px-3 py-2.5">{v.bettingSeconds}s</td>
                  <td className="px-3 py-2.5">{v.minBetCoins}–{v.maxBetPerColorCoins} / {v.maxTotalBetPerRoundCoins}</td>
                  <td className="px-3 py-2.5">{v.updatedBy}</td>
                  <td className="px-3 py-2.5">{formatDate(v.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
});
