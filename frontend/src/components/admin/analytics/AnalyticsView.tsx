"use client";

import { StatCard, fmt } from "@/components/admin/StatCard";
import { TrendsPanel, ModelHealthPanel, SatisfactionBar } from "@/components/admin/analytics/charts";
import { ReingestPanel } from "@/components/admin/ops/ReingestPanel";
import { PruneAnalyticsPanel } from "@/components/admin/ops/PruneAnalyticsPanel";
import { SiteGuide } from "@/components/admin/SiteGuide";
import type { AdminStats, LocationStat } from "@/lib/admin/stats";

export type Period = "week" | "month" | "all";
export const PERIOD_LABELS: Record<Period, string> = { week: "This week", month: "This month", all: "All time" };

/** The Analytics view: every figure for the chosen period. */
export function AnalyticsView({ stats, period }: { stats: AdminStats; period: Period }) {
  const conv        = stats.conversations[period];
  const site        = stats.site_visitors[period];
  const feedback    = stats.feedback[period];
  const topQs       = stats.top_questions[period];
  const exp         = stats.experience[period];
  const blogEng     = stats.blog_engagement[period];
  const siteLocations = stats.location.site[period];
  const chatLocations = stats.location.chat[period];
  const pages       = stats.pages[period];
  const models      = stats.models?.[period] ?? [];
  const topPosts    = [...stats.blog.posts].sort((a, b) => b.views - a.views).slice(0, 8);

  return (<>
      {/* Top stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 sm:gap-x-6 gap-y-2">
        <StatCard
          label="Site Visitors"
          value={site.unique_visitors}
          sub={`${fmt(site.total_visits)} total page loads`}
          color="indigo"
        />
        <StatCard
          label="Chat Users"
          value={conv.unique_visitors}
          sub={`${(Math.round(conv.total_responses / Math.max(conv.unique_visitors, 1) * 10) / 10).toFixed(1)} avg msgs/visitor`}
        />
        <StatCard
          label="Conversations"
          value={conv.total_responses}
          sub={`${fmt(conv.sessions)} session${conv.sessions !== 1 ? "s" : ""}`}
        />
        <StatCard
          label="Satisfaction"
          value={feedback.total > 0 ? `${feedback.satisfaction_pct}%` : "·"}
          sub={`from ${feedback.total} rated responses`}
          color={feedback.satisfaction_pct >= 70 ? "emerald" : feedback.satisfaction_pct > 0 ? "rose" : "default"}
        />
        <StatCard
          label="Avg Experience"
          value={exp.total > 0 ? `${exp.average}/5` : "·"}
          sub={`from ${exp.total} visitor rating${exp.total !== 1 ? "s" : ""}`}
          color={exp.average >= 4 ? "emerald" : exp.average >= 3 ? "default" : exp.total > 0 ? "rose" : "default"}
        />
        <StatCard
          label="Blog Views"
          value={stats.blog.total_views}
          sub={`${fmt(stats.blog.total_claps)} claps across ${stats.blog.posts.length} posts`}
        />
      </div>

      {/* 30-day trends */}
      <TrendsPanel trends={stats.trends} />

      {/* Avocado model health */}
      <ModelHealthPanel models={models} />

      {/* Knowledge base reingest */}
      <ReingestPanel />

      {/* Metrics cleanup */}
      <PruneAnalyticsPanel />

      {/* Questions + Feedback */}
      <div className="grid lg:grid-cols-2 gap-6">

        {/* Top questions */}
        <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle mb-4">Top Questions</h2>
          {topQs.length === 0 ? (
            <p className="text-sm text-fg-faint">No questions logged yet.</p>
          ) : (
            <ol className="space-y-2">
              {topQs.map((q, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="text-[10px] font-mono text-fg-faint mt-0.5 w-4 shrink-0">{i + 1}.</span>
                  <span className="text-xs text-fg-muted leading-relaxed flex-1 min-w-0 truncate" title={q.text}>
                    {q.text}
                  </span>
                  <span className="text-[10px] font-semibold tabular-nums bg-surface-raised border border-border rounded-lg px-2 py-0.5 text-fg-muted shrink-0">
                    {q.count}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Feedback breakdown */}
        <div className="rounded-xl border border-border bg-surface p-4 sm:p-5 space-y-4 sm:space-y-5">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Response Feedback</h2>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg bg-surface-raised border border-border p-2.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-fg">{feedback.total}</p>
              <p className="text-[9px] sm:text-[10px] text-fg-faint mt-0.5">Total rated</p>
            </div>
            <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-2.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-emerald-600 dark:text-emerald-400">{feedback.positive}</p>
              <p className="text-[9px] sm:text-[10px] text-emerald-700 dark:text-emerald-500 mt-0.5 flex items-center justify-center gap-0.5">
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z"/><path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                Positive
              </p>
            </div>
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-2.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-rose-600 dark:text-rose-400">{feedback.negative}</p>
              <p className="text-[9px] sm:text-[10px] text-rose-700 dark:text-rose-500 mt-0.5 flex items-center justify-center gap-0.5">
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10z"/><path d="M17 2h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"/></svg>
                Negative
              </p>
            </div>
          </div>
          <SatisfactionBar positive={feedback.positive} negative={feedback.negative} />

          {/* All-time conversation comparison */}
          <div className="pt-3 border-t border-border space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-fg-subtle">Conversations by period</p>
            {(["week", "month", "all"] as Period[]).map((p) => {
              const c = stats.conversations[p];
              const maxVal = stats.conversations.all.total_responses || 1;
              return (
                <div key={p} className="flex items-center gap-3">
                  <span className="text-[10px] text-fg-faint w-20 shrink-0">{PERIOD_LABELS[p]}</span>
                  <div className="flex-1 h-1.5 bg-surface-raised rounded-full overflow-hidden">
                    <div
                      className="h-full bg-accent rounded-full"
                      style={{ width: `${Math.round((c.total_responses / maxVal) * 100)}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold tabular-nums text-fg-muted w-8 text-right shrink-0">
                    {fmt(c.total_responses)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Visitor Experience Ratings */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Visitor Experience</h2>
          {exp.total > 0 && (
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-0.5">
                {[1,2,3,4,5].map((s) => (
                  <svg key={s} width="13" height="13" viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                    className={s <= Math.round(exp.average) ? "fill-amber-400 stroke-amber-400" : "fill-none stroke-fg-faint"}>
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                  </svg>
                ))}
              </div>
              <span className="text-sm font-bold text-fg">{exp.average}</span>
              <span className="text-[10px] text-fg-faint">/ 5 from {exp.total} rating{exp.total !== 1 ? "s" : ""}</span>
            </div>
          )}
        </div>
        {exp.total === 0 ? (
          <p className="text-xs text-fg-faint">No ratings yet, visitors will see the rating widget after their first chat exchange.</p>
        ) : (
          <div className="space-y-2">
            {[5,4,3,2,1].map((star) => {
              const count = exp.distribution[star] ?? 0;
              const pct = exp.total > 0 ? Math.round((count / exp.total) * 100) : 0;
              return (
                <div key={star} className="flex items-center gap-3">
                  <span className="text-[11px] text-fg-faint w-4 shrink-0 text-right">{star}</span>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="#fbbf24" stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  <div className="flex-1 h-2 bg-surface-raised rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-400 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] tabular-nums text-fg-faint w-6 text-right shrink-0">{count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Site visitors breakdown */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Site Visitors</h2>
          <span className="text-[11px] text-fg-faint">all unique IPs, hashed, every page load</span>
        </div>
        <div className="grid grid-cols-3 gap-3 mb-5">
          {(["week", "month", "all"] as Period[]).map((p) => {
            const sv = stats.site_visitors[p];
            return (
              <div key={p} className={`rounded-lg border p-3 text-center ${p === period ? "border-accent bg-accent/5" : "border-border bg-surface-raised"}`}>
                <p className="text-xl sm:text-2xl font-bold tabular-nums text-fg">{fmt(sv.unique_visitors)}</p>
                <p className="text-[9px] sm:text-[10px] text-fg-faint mt-0.5">{PERIOD_LABELS[p]}</p>
                <p className="text-[9px] text-fg-faint">{fmt(sv.total_visits)} loads</p>
              </div>
            );
          })}
        </div>
        <div className="space-y-2">
          {(["week", "month", "all"] as Period[]).map((p) => {
            const sv = stats.site_visitors[p];
            const maxVal = stats.site_visitors.all.unique_visitors || 1;
            return (
              <div key={p} className="flex items-center gap-3">
                <span className="text-[10px] text-fg-faint w-20 shrink-0">{PERIOD_LABELS[p]}</span>
                <div className="flex-1 h-1.5 bg-surface-raised rounded-full overflow-hidden">
                  <div className="h-full bg-accent rounded-full" style={{ width: `${Math.round((sv.unique_visitors / maxVal) * 100)}%` }} />
                </div>
                <span className="text-[10px] font-semibold tabular-nums text-fg-muted w-8 text-right shrink-0">{fmt(sv.unique_visitors)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Blog table */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Blog Performance</h2>
          <div className="flex items-center gap-3 text-[11px] text-fg-faint">
            <span><strong className="text-fg-muted">{fmt(stats.blog.total_views)}</strong> views</span>
            <span><strong className="text-fg-muted">{fmt(stats.blog.total_claps)}</strong> claps</span>
          </div>
        </div>
        {topPosts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-fg-faint">No blog data yet.</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-xs min-w-[320px]">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Post</th>
                <th className="text-right px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Views</th>
                <th className="text-right px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Claps</th>
              </tr>
            </thead>
            <tbody>
              {topPosts.map((p, i) => (
                <tr key={p.slug} className={i < topPosts.length - 1 ? "border-b border-border" : ""}>
                  <td className="px-3 sm:px-5 py-3 text-fg-muted font-medium max-w-[140px] sm:max-w-xs">
                    <a
                      href={`/blog/${p.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-accent transition-colors truncate block"
                    >
                      {p.slug}
                    </a>
                  </td>
                  <td className="px-3 sm:px-5 py-3 text-right tabular-nums text-fg-muted font-semibold">{fmt(p.views)}</td>
                  <td className="px-3 sm:px-5 py-3 text-right tabular-nums text-fg-muted">{fmt(p.claps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* Location breakdown */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle mb-4">Visitor Locations</h2>
        <div className="grid lg:grid-cols-2 gap-6">
          {([["Site Visitors", siteLocations], ["Chat Users", chatLocations]] as [string, LocationStat[]][]).map(([label, locs]) => (
            <div key={label}>
              <p className="text-[10px] font-bold uppercase tracking-widest text-fg-subtle mb-2">{label}</p>
              {locs.length === 0 ? (
                <p className="text-xs text-fg-faint">No geo data yet, populates as visitors arrive.</p>
              ) : (
                <div className="space-y-1.5">
                  {locs.map((l) => {
                    const maxV = locs[0]?.unique_visitors || 1;
                    const pct = Math.round((l.unique_visitors / maxV) * 100);
                    return (
                      <div key={l.country} className="flex items-center gap-2">
                        <span className="text-[11px] text-fg-muted w-20 sm:w-28 shrink-0 truncate">{l.country}</span>
                        <div className="flex-1 h-1.5 bg-surface-raised rounded-full overflow-hidden">
                          <div className="h-full bg-accent rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[10px] tabular-nums text-fg-faint w-6 text-right shrink-0">{fmt(l.unique_visitors)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Page visits */}
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle mb-4">Top Pages</h2>
        {pages.length === 0 ? (
          <p className="text-xs text-fg-faint">No page data yet.</p>
        ) : (
          <div className="space-y-1.5">
            {pages.map((p) => {
              const maxS = pages[0]?.sessions || 1;
              const pct = Math.round((p.sessions / maxS) * 100);
              return (
                <div key={p.page} className="flex items-center gap-3">
                  <span className="font-mono text-[10px] text-fg-muted w-24 sm:w-36 shrink-0 truncate" title={p.page}>{p.page}</span>
                  <div className="flex-1 h-1.5 bg-surface-raised rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-[10px] tabular-nums text-fg-faint shrink-0">{fmt(p.sessions)} sessions</span>
                  <span className="text-[10px] tabular-nums text-fg-faint shrink-0 hidden sm:inline">{fmt(p.unique_visitors)} uniq</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Blog engagement — session-based opens + revisits */}
      <div className="rounded-card border border-border bg-surface overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-fg-subtle">Blog Engagement</h2>
          <div className="flex items-center gap-3 text-[11px] text-fg-faint">
            <span><strong className="text-fg-muted">{fmt(blogEng.total_opens)}</strong> total opens</span>
            <span className="text-[9px]">· 10-min session dedup · revisit = same IP opens again after 10 min</span>
          </div>
        </div>
        {blogEng.posts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-fg-faint">No blog session data yet, populates as readers open posts.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[440px]">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Post</th>
                  <th className="text-right px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Opens</th>
                  <th className="text-right px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Readers</th>
                  <th className="text-right px-3 sm:px-5 py-2.5 text-fg-subtle font-semibold uppercase tracking-wider text-[10px]">Revisit %</th>
                </tr>
              </thead>
              <tbody>
                {blogEng.posts.map((p, i) => (
                  <tr key={p.slug} className={i < blogEng.posts.length - 1 ? "border-b border-border" : ""}>
                    <td className="px-3 sm:px-5 py-3 text-fg-muted font-medium max-w-[140px] sm:max-w-xs">
                      <a href={`/blog/${p.slug}`} target="_blank" rel="noopener noreferrer"
                         className="hover:text-accent transition-colors truncate block">{p.slug}</a>
                    </td>
                    <td className="px-3 sm:px-5 py-3 text-right tabular-nums text-fg-muted font-semibold">{fmt(p.total_opens)}</td>
                    <td className="px-3 sm:px-5 py-3 text-right tabular-nums text-fg-muted">{fmt(p.unique_readers)}</td>
                    <td className="px-3 sm:px-5 py-3 text-right tabular-nums">
                      <span className={`font-semibold ${p.revisit_rate >= 30 ? "text-emerald-600 dark:text-emerald-400" : "text-fg-muted"}`}>
                        {p.revisit_rate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Site Guide */}
      <SiteGuide />
  </>);
}
