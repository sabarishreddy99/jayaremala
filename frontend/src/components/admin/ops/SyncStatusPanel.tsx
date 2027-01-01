"use client";

import { useCallback, useState } from "react";
import { API_BASE_URL } from "@/lib/api/client";
import { useLoadOnMount } from "@/lib/hooks";
import { useReingest } from "@/lib/admin/useReingest";
import { getAdminToken } from "@/lib/admin/tokens";

// ── Sync Status Panel ──────────────────────────────────────────────────────────

interface SyncStatus {
  content_db: { blogs: number; labs: number; quotes: number };
  json_files: Record<string, number>;
  chromadb: { total: number; by_type: Record<string, number> };
  last_ingest_ts: number | null;
  ingest_running: boolean;
}

function timeAgo(ts: number): string {
  const secs = Math.floor((Date.now() / 1000) - ts);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

export function SyncStatusPanel() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/sync-status`, {
        headers: { Authorization: `Bearer ${getAdminToken()}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setLoadError(null);
      setStatus(await res.json());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load sync status");
    }
  }, []);

  // Same sync as the knowledge-base panel; the table refreshes when it ends.
  const { running: syncing, result: syncResult, error: syncError, finishedAt, run: runSync } = useReingest(() => { void fetchStatus(); });
  const lastSyncTime = finishedAt?.toLocaleTimeString() ?? null;

  useLoadOnMount(fetchStatus);

  const CONTENT_ROWS: { key: string; label: string; source: "db+json" | "json" }[] = [
    { key: "blog",         label: "Blog posts",    source: "db+json" },
    { key: "lab",          label: "Lab entries",   source: "db+json" },
    { key: "quotes",       label: "Quotes",        source: "db+json" },
    { key: "experience",   label: "Experience",    source: "json"    },
    { key: "education",    label: "Education",     source: "json"    },
    { key: "projects",     label: "Projects",      source: "json"    },
    { key: "apps",         label: "Hosted Apps",   source: "json"    },
    { key: "skills",       label: "Skills",        source: "json"    },
    { key: "testimonials", label: "Testimonials",  source: "json"    },
    { key: "gallery",      label: "Gallery",       source: "json"    },
    { key: "case-studies", label: "Case studies",  source: "json"    },
    { key: "profile",      label: "Profile & stories", source: "json" },
    { key: "site",         label: "Site pages",    source: "json"    },
    { key: "spotlights",   label: "Spotlights",    source: "json"    },
  ];

  const chromaByType = status?.chromadb.by_type ?? {};
  const jsonFiles = status?.json_files ?? {};
  const contentDb = status?.content_db ?? { blogs: 0, labs: 0, quotes: 0 };

  function dbCount(key: string): number | null {
    if (key === "blog")   return contentDb.blogs;
    if (key === "lab")    return contentDb.labs;
    if (key === "quotes") return contentDb.quotes;
    return null;
  }

  function chromaCount(key: string): number {
    // Content row → the document `type` ingest writes (see /admin/sync-status).
    const map: Record<string, string> = {
      blog: "blog", lab: "lab", quotes: "quote",
      experience: "experience", education: "education", projects: "project", apps: "app",
      skills: "skills", testimonials: "testimonial", gallery: "gallery",
      "case-studies": "case_study", profile: "profile", site: "site", spotlights: "spotlights",
    };
    return chromaByType[map[key] ?? key] ?? 0;
  }

  function rowStatus(key: string, source: "db+json" | "json"): "ok" | "warn" | "unknown" {
    if (!status) return "unknown";
    const json = jsonFiles[key] ?? 0;
    if (source === "db+json") {
      const db = dbCount(key) ?? 0;
      return db === json ? "ok" : "warn";
    }
    return json > 0 ? "ok" : "warn";
  }

  const allOk = status !== null && CONTENT_ROWS.every((r) => rowStatus(r.key, r.source) === "ok");

  return (
    <div className="space-y-4">
      {/* Status header */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle mb-1">Content Sync Status</h2>
            <p className="text-[11px] text-fg-muted leading-relaxed max-w-xl">
              What is in content.db, the knowledge files, and Avocado&apos;s index. Live edits are indexed when you save;
              GitHub edits once their deploy finishes. <span className="font-semibold">Sync now</span> catches anything in between.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => { setRefreshing(true); void fetchStatus().finally(() => setRefreshing(false)); }}
              disabled={refreshing || syncing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-3 py-2 text-[11px] font-medium text-fg-muted hover:text-fg hover:border-border-strong transition-colors disabled:opacity-40"
              title="Refresh status"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={refreshing ? "animate-spin" : ""}>
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>
              </svg>
              Refresh
            </button>
            <button
              onClick={() => runSync()}
              disabled={syncing || refreshing}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-50 shadow-sm shadow-accent/20"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={syncing ? "animate-spin" : ""}>
                <path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
              </svg>
              {syncing ? "Syncing…" : "Sync now"}
            </button>
          </div>
        </div>

        {loadError && (
          <p className="mb-4 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-400">{loadError}</p>
        )}

        {/* Per-type table */}
        <div className="rounded-lg border border-border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-raised">
                <th className="text-left px-3 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-fg-subtle">Content Type</th>
                <th className="text-center px-3 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-fg-subtle">DB</th>
                <th className="text-center px-3 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-fg-subtle">JSON</th>
                <th className="text-center px-3 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-fg-subtle hidden sm:table-cell">Avocado</th>
                <th className="text-center px-3 py-2.5 text-[10px] font-semibold uppercase tracking-widest text-fg-subtle">Status</th>
              </tr>
            </thead>
            <tbody>
              {CONTENT_ROWS.map((row, i) => {
                const db = dbCount(row.key);
                const json = jsonFiles[row.key] ?? 0;
                const chroma = chromaCount(row.key);
                const st = rowStatus(row.key, row.source);
                const isLast = i === CONTENT_ROWS.length - 1;
                return (
                  <tr key={row.key} className={`${isLast ? "" : "border-b border-border"} hover:bg-surface-raised/50 transition-colors`}>
                    <td className="px-3 py-2.5 font-medium text-fg-muted">{row.label}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">
                      {db !== null ? (
                        <span className="text-fg font-semibold">{db}</span>
                      ) : (
                        <span className="text-fg-faint text-[10px]">JSON only</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums">
                      {status ? (
                        <span className={`font-semibold ${db !== null && db !== json ? "text-amber-600 dark:text-amber-400" : "text-fg"}`}>{json}</span>
                      ) : (
                        <span className="text-fg-faint animate-pulse">·</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums hidden sm:table-cell">
                      {status ? (
                        <span className="text-fg-muted">{chroma}</span>
                      ) : (
                        <span className="text-fg-faint animate-pulse">·</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {!status ? (
                        <span className="inline-block w-2 h-2 rounded-full bg-fg-faint/30 animate-pulse" />
                      ) : st === "ok" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                          <span className="text-[10px] font-medium hidden sm:inline">Synced</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                          <span className="text-[10px] font-medium hidden sm:inline">Out of sync</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer: ChromaDB total + last sync */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-border">
          <div className="flex items-center gap-4 text-[11px] text-fg-faint">
            <span>
              Avocado index:{" "}
              <span className="font-semibold text-fg-muted tabular-nums">{status?.chromadb.total ?? "·"}</span>{" "}
              total docs
            </span>
            {status?.last_ingest_ts && (
              <span>
                Last synced:{" "}
                <span className="font-semibold text-fg-muted">{timeAgo(status.last_ingest_ts)}</span>
              </span>
            )}
            {status?.ingest_running && (
              <span className="inline-flex items-center gap-1 text-accent animate-pulse">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="animate-spin"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                Sync in progress
              </span>
            )}
          </div>
          {status && (
            <span className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-[10px] font-semibold border ${
              allOk
                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                : "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800"
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${allOk ? "bg-emerald-500" : "bg-amber-500 animate-pulse"}`} />
              {allOk ? "All synced" : "Sync needed"}
            </span>
          )}
        </div>
      </div>

      {/* Sync result */}
      {syncResult && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            Sync complete
            {lastSyncTime && <span className="font-normal text-emerald-600/70 dark:text-emerald-500/70">· {lastSyncTime}</span>}
          </span>
          <div className="ml-auto flex items-center gap-3 text-[11px] tabular-nums text-fg-muted">
            <span><span className="font-semibold text-fg">{syncResult.added}</span> added</span>
            <span><span className="font-semibold text-fg">{syncResult.updated}</span> updated</span>
            {syncResult.deleted > 0 && <span><span className="font-semibold text-rose-600 dark:text-rose-400">{syncResult.deleted}</span> removed</span>}
            <span><span className="font-semibold text-fg">{syncResult.unchanged}</span> unchanged</span>
            <span className="border-l border-border pl-3"><span className="font-semibold text-fg">{syncResult.total}</span> total in Avocado</span>
          </div>
        </div>
      )}

      {syncError && (
        <p className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-400">{syncError}</p>
      )}

      {/* What each column means */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle">How sync works</p>
        <div className="grid sm:grid-cols-3 gap-3">
          {[
            { label: "DB (content.db)", color: "text-fg", desc: "Live SQLite database on the server. Blog, Lab, and Quotes entries you create/edit via admin live here first." },
            { label: "JSON (knowledge files)", color: "text-fg", desc: "Files baked into the backend. DB-managed content is regenerated here after each change. Profile, Experience, Education, etc. live only here and update on GitHub push." },
            { label: "Avocado (ChromaDB)", color: "text-accent", desc: "Vector index used by the AI chatbot. Sync now re-reads every knowledge file and re-embeds only what changed, usually in under a second." },
          ].map((item) => (
            <div key={item.label} className="border border-border-subtle rounded p-3 space-y-1">
              <p className={`text-[11px] font-semibold ${item.color}`}>{item.label}</p>
              <p className="text-[10px] text-fg-faint leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-fg-faint leading-relaxed">
          <span className="font-semibold text-amber-600 dark:text-amber-400">Out of sync</span> means the DB row count differs from the JSON file count, usually because a content change is still in flight. Sync now resolves it.
          Changes to Profile, Experience, Education, Projects, Skills, Testimonials, and Gallery made via admin go to GitHub first, rebuild the Docker image, and are visible here after the next deployment (~2–3 min).
        </p>
      </div>
    </div>
  );
}
