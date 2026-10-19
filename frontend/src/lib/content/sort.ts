/** Ordering for posts and lab entries, shared by the build and the browser (no fs). */

const STATUS_ORDER: Record<string, number> = { active: 0, paused: 1, shipped: 2 };

/** Newest first, by the immutable publishedAt, falling back to the display date. */
export function sortPosts<T extends { publishedAt?: string; date: string }>(posts: T[]): T[] {
  return [...posts].sort((a, b) => ((a.publishedAt ?? a.date) < (b.publishedAt ?? b.date) ? 1 : -1));
}

/** Active first, then paused, then shipped; most recently updated first within each. */
export function sortLabEntries<T extends { status: string; updatedAt: string }>(entries: T[]): T[] {
  return [...entries].sort(
    (a, b) =>
      (STATUS_ORDER[a.status] ?? 0) - (STATUS_ORDER[b.status] ?? 0) ||
      (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0),
  );
}
