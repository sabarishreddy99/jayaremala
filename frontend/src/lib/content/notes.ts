/**
 * Blog posts and lab entries as the home page's pile of notes. Pure mapping,
 * no filesystem, so the build (merged.ts) and the browser (NoteStackLive) turn
 * the same entry into the same note.
 */
import type { Note } from "@/components/portfolio/NoteStack";
import type { PostMeta } from "./blog";
import type { LabMeta } from "./lab";

type PostLike = Pick<PostMeta, "slug" | "title" | "date" | "description" | "tags"> &
  Partial<Pick<PostMeta, "publishedAt" | "readingTime" | "image">>;
type LabLike = Pick<LabMeta, "slug" | "title" | "status" | "description" | "startedAt" | "updatedAt" | "tech">;

export function postNote(p: PostLike): Note {
  return {
    href: `/blog/${p.slug}`,
    kind: "Blog",
    meta: `${p.readingTime ?? 1} min read`,
    date: p.publishedAt ?? p.date,
    title: p.title,
    description: p.description,
    tags: p.tags,
    image: p.image,
  };
}

export function labNote(l: LabLike): Note {
  return {
    href: `/lab/${l.slug}`,
    kind: "Lab",
    meta: l.status,
    date: l.updatedAt || l.startedAt,
    title: l.title,
    description: l.description,
    tags: l.tech,
  };
}
