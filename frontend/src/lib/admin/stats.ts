// The shape of GET /stats/admin, which every Analytics figure reads.

export interface PeriodStats    { total_responses: number; unique_visitors: number; sessions: number }
export interface SiteVisitStats { total_visits: number; unique_visitors: number }
export interface Feedback        { total: number; positive: number; negative: number; satisfaction_pct: number }
export interface Question        { text: string; count: number }
export interface BlogPost         { slug: string; views: number; claps: number }
export interface BlogSummary      { total_views: number; total_claps: number; posts: BlogPost[] }
export interface ExperienceSummary{ total: number; average: number; distribution: Record<string, number> }
export interface LocationStat     { country: string; visits: number; unique_visitors: number }
export interface PageStat         { page: string; sessions: number; unique_visitors: number }
export interface ModelStat        { model: string; count: number; avg_ms: number }
export interface DailyCount       { date: string; count: number }
export interface BlogEngPost      { slug: string; unique_readers: number; total_opens: number; revisiting_readers: number; revisit_rate: number }
export interface BlogEngagement   { total_opens: number; posts: BlogEngPost[] }
export type ByPeriod<T> = { week: T; month: T; all: T };

export interface AdminStats {
  conversations:   ByPeriod<PeriodStats>;
  feedback:        ByPeriod<Feedback>;
  top_questions:   ByPeriod<Question[]>;
  experience:      ByPeriod<ExperienceSummary>;
  blog:            BlogSummary;
  site_visitors:   ByPeriod<SiteVisitStats>;
  blog_engagement: ByPeriod<BlogEngagement>;
  location: {
    site: ByPeriod<LocationStat[]>;
    chat: ByPeriod<LocationStat[]>;
  };
  pages: ByPeriod<PageStat[]>;
  models?: ByPeriod<ModelStat[]>;
  trends?: { visitors: DailyCount[]; conversations: DailyCount[] };
}
