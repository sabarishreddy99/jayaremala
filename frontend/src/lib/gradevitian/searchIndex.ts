/** Search scoring over the page registry (lib/gradevitian/pages.ts). */
import type { GVPage } from "@/lib/gradevitian/pages";

/** Token-AND scoring: all query words must match somewhere; title/keyword hits rank higher. */
export function searchGV(query: string, items: GVPage[]): GVPage[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const tokens = q.split(/\s+/);

  return items
    .map((it) => {
      const title = it.title.toLowerCase();
      const kw = (it.keywords ?? []).join(" ").toLowerCase();
      const hay = `${title} ${it.description.toLowerCase()} ${kw} ${it.category.toLowerCase()}`;
      let score = 0;
      for (const t of tokens) {
        if (!hay.includes(t)) return { it, score: -1 };
        if (title.startsWith(t)) score += 6;
        if (title.includes(t)) score += 4;
        if (kw.includes(t)) score += 3;
        if (it.description.toLowerCase().includes(t)) score += 1;
      }
      return { it, score };
    })
    .filter((s) => s.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.it);
}
