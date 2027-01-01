"use client";

import { useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { getAdminToken } from "@/lib/admin/tokens";

// ── Prune analytics panel ─────────────────────────────────────────────────────

type PruneResult = {
  blog_views_removed: number;
  blog_claps_removed: number;
  blog_sessions_removed: number;
  page_visits_removed: number;
  total_removed: number;
  live_blogs: number;
  live_labs: number;
};

export function PruneAnalyticsPanel() {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PruneResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<string | null>(null);

  async function handlePrune() {
    setRunning(true);
    setResult(null);
    setError(null);
    const token = getAdminToken();
    try {
      const res = await fetch(`${API_BASE_URL}/admin/prune-analytics`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: PruneResult = await res.json();
      setResult(data);
      setLastRun(new Date().toLocaleTimeString());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setRunning(false);
    }
  }

  const nothingRemoved = result && result.total_removed === 0;

  return (
    <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div className="min-w-0">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle mb-1">Refresh Metrics</h2>
          <p className="text-[11px] text-fg-muted leading-relaxed">
            Cross-checks live content against stored analytics and removes orphaned rows, views, claps, sessions, and page visits for any blog or lab entry that no longer exists.
          </p>
        </div>
        <button
          onClick={handlePrune}
          disabled={running}
          className="shrink-0 inline-flex items-center gap-2 rounded-lg border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-fg-muted hover:text-fg hover:border-fg-muted transition-colors disabled:opacity-50"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            className={running ? "animate-spin" : ""}>
            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
            <path d="M21 3v5h-5"/>
            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
            <path d="M8 16H3v5"/>
          </svg>
          {running ? "Checking…" : "Refresh Metrics"}
        </button>
      </div>

      {result && (
        <div className={`rounded-lg border px-3 py-2.5 ${
          nothingRemoved
            ? "bg-surface-raised border-border"
            : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800"
        }`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
              nothingRemoved ? "text-fg-muted" : "text-amber-700 dark:text-amber-400"
            }`}>
              {nothingRemoved ? (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6L9 17l-5-5"/>
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>
                </svg>
              )}
              {nothingRemoved ? "Already clean" : `${result.total_removed} orphaned row${result.total_removed !== 1 ? "s" : ""} removed`}
              {lastRun && <span className="font-normal opacity-60">· {lastRun}</span>}
            </span>
            <span className="text-[11px] text-fg-faint ml-auto">
              {result.live_blogs} blog{result.live_blogs !== 1 ? "s" : ""} · {result.live_labs} lab{result.live_labs !== 1 ? "s" : ""} retained
            </span>
          </div>
          {!nothingRemoved && (
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] tabular-nums text-fg-muted">
              {result.blog_views_removed > 0    && <span><span className="font-semibold text-fg">{result.blog_views_removed}</span> views</span>}
              {result.blog_claps_removed > 0    && <span><span className="font-semibold text-fg">{result.blog_claps_removed}</span> claps</span>}
              {result.blog_sessions_removed > 0 && <span><span className="font-semibold text-fg">{result.blog_sessions_removed}</span> sessions</span>}
              {result.page_visits_removed > 0   && <span><span className="font-semibold text-fg">{result.page_visits_removed}</span> page visits</span>}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="mt-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-400">{error}</p>
      )}
    </div>
  );
}
