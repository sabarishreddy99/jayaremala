/**
 * Every blog post and lab entry the site knows about at build time: the MDX
 * files, plus anything written in the admin (the content API). MDX is the
 * baseline so a post is never dropped when the API is down or behind; an API
 * copy overrides by slug (admin edits) and adds admin-only entries.
 *
 * Server-only (reads the filesystem). Client components merge the same way at
 * runtime with SWR — see BlogSectionDynamic / LabSectionDynamic / NoteStack.
 */
import { getAllPosts, type PostMeta } from "./blog";
import { getAllLabEntries, type LabMeta } from "./lab";
import { sortLabEntries, sortPosts } from "./sort";
import {
  normalizeBlogPost,
  normalizeLabEntry,
  type ApiBlogPost,
  type ApiLabEntry,
} from "@/lib/api/content";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

async function fetchList<T>(path: string): Promise<T[]> {
  try {
    const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(5000) });
    return res.ok ? ((await res.json()) as T[]) : [];
  } catch {
    return []; // API not reachable at build time: MDX alone
  }
}

// One request per build worker, however many pages ask.
let postsOnce: Promise<PostMeta[]> | null = null;
let labOnce: Promise<LabMeta[]> | null = null;

export function getMergedPosts(): Promise<PostMeta[]> {
  postsOnce ??= fetchList<ApiBlogPost>("/content/blog").then((api) => {
    const merged = new Map(getAllPosts().map((p) => [p.slug, p]));
    for (const p of api) {
      const live = normalizeBlogPost(p);
      // The API copy may not carry the MDX cover image; keep the static one.
      merged.set(p.slug, { ...live, image: live.image ?? merged.get(p.slug)?.image });
    }
    return sortPosts([...merged.values()]);
  });
  return postsOnce;
}

export function getMergedLabEntries(): Promise<LabMeta[]> {
  labOnce ??= fetchList<ApiLabEntry>("/content/lab").then((api) => {
    const merged = new Map(getAllLabEntries().map((e) => [e.slug, e]));
    for (const e of api) merged.set(e.slug, normalizeLabEntry(e));
    return sortLabEntries([...merged.values()]);
  });
  return labOnce;
}
