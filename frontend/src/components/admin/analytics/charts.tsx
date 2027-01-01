"use client";

import { fmt } from "@/components/admin/StatCard";
import type { DailyCount } from "@/lib/admin/stats";

// ── Sub-components ────────────────────────────────────────────────────────────

export function SatisfactionBar({ positive, negative }: { positive: number; negative: number }) {
  const total = positive + negative;
  if (total === 0) return <p className="text-xs text-fg-faint">No feedback yet</p>;
  const pct = Math.round((positive / total) * 100);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
          {positive} positive
        </span>
        <span className="text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1">
          {negative} negative
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10z"/><path d="M17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>
        </span>
      </div>
      <div className="h-2 rounded-full bg-surface-raised overflow-hidden">
        <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[10px] text-fg-faint text-center">{pct}% satisfaction from {total} rated responses</p>
    </div>
  );
}

// ── Trends sparklines ───────────────────────────────────────────────────────────

function Sparkline({ data, color, id: key }: { data: { date: string; count: number }[]; color: string; id: string }) {
  if (!data.length) return null;
  const W = 100, H = 28;
  const max = Math.max(1, ...data.map((d) => d.count));
  const step = data.length > 1 ? W / (data.length - 1) : W;
  const pts = data.map((d, i) => [i * step, H - (d.count / max) * (H - 3) - 1.5]);
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L ${W} ${H} L 0 ${H} Z`;
  const id = `spark-${key}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="w-full h-8">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function TrendsPanel({ trends }: { trends?: { visitors: DailyCount[]; conversations: DailyCount[] } }) {
  if (!trends) return null;
  const series = [
    { label: "Site visitors", data: trends.visitors,      color: "var(--accent)", id: "visitors" },
    { label: "Conversations", data: trends.conversations, color: "var(--pit)",    id: "conversations" },
  ];
  return (
    <div className="grid sm:grid-cols-2 gap-4">
      {series.map((s) => {
        const total = s.data.reduce((a, d) => a + d.count, 0);
        const peak = Math.max(0, ...s.data.map((d) => d.count));
        return (
          <div key={s.label} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">{s.label} · 30 days</h2>
              <span className="text-[11px] text-fg-faint tabular-nums">{fmt(total)} total · peak {peak}/day</span>
            </div>
            <Sparkline data={s.data} color={s.color} id={s.id} />
          </div>
        );
      })}
    </div>
  );
}

// ── Model health ──────────────────────────────────────────────────────────────

export function ModelHealthPanel({ models }: { models: { model: string; count: number; avg_ms: number }[] }) {
  const total = models.reduce((s, m) => s + m.count, 0);
  const primary = models[0];
  const primaryShare = total > 0 && primary ? Math.round((primary.count / total) * 100) : 0;
  const lats = models.filter((m) => m.avg_ms > 0);
  const avgMs = lats.length
    ? Math.round(lats.reduce((s, m) => s + m.avg_ms * m.count, 0) / lats.reduce((s, m) => s + m.count, 0))
    : 0;
  const healthy = primaryShare >= 85;
  const COLORS = ["bg-[var(--skin)]", "bg-[var(--flesh)]", "bg-[var(--pit)]", "bg-amber-500", "bg-sky-500", "bg-zinc-400"];

  return (
    <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-2.5 mb-4">
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Avocado Model Health</h2>
        {total > 0 && (
          <span className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-[10px] font-semibold ${
            healthy
              ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800"
              : "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${healthy ? "bg-emerald-500" : "bg-amber-500 animate-pulse"}`} />
            {healthy ? "Healthy" : "Fallback churn"}
          </span>
        )}
        {avgMs > 0 && (
          <span className={`text-[11px] font-semibold tabular-nums ${avgMs <= 4000 ? "text-emerald-600 dark:text-emerald-400" : avgMs <= 9000 ? "text-amber-600 dark:text-amber-400" : "text-rose-600 dark:text-rose-400"}`}>
            ~{(avgMs / 1000).toFixed(1)}s avg
          </span>
        )}
      </div>

      {total === 0 ? (
        <p className="text-sm text-fg-faint">No responses recorded yet for this period.</p>
      ) : (
        <>
          <div className="flex h-2.5 w-full rounded-full overflow-hidden mb-3">
            {models.map((m, i) => (
              <div key={m.model} className={COLORS[i % COLORS.length]} style={{ width: `${(m.count / total) * 100}%` }} title={`${m.model}: ${m.count}`} />
            ))}
          </div>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {models.map((m, i) => (
              <li key={m.model} className="flex items-center gap-2 text-xs min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${COLORS[i % COLORS.length]}`} />
                <span className="font-mono text-fg-muted truncate">{m.model}</span>
                <span className="ml-auto tabular-nums text-fg-faint shrink-0">
                  {m.avg_ms > 0 && <span className="text-fg-muted mr-2">{(m.avg_ms / 1000).toFixed(1)}s</span>}
                  {m.count} · {Math.round((m.count / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
          {!healthy && (
            <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
              The primary model is serving only {primaryShare}% of responses, the chain is falling back (usually free-tier 429s). Reorder <span className="font-mono">GEMINI_MODEL</span> to put a quota-healthy model first to cut latency.
            </p>
          )}
        </>
      )}
    </div>
  );
}
