"use client";

import { useMemo } from "react";
import useSWR from "swr";
import NoteStack, { type Note } from "./NoteStack";
import { labNote, postNote } from "@/lib/content/notes";
import { sortLabEntries, sortPosts } from "@/lib/content/sort";
import {
  BLOG_POSTS_KEY,
  LAB_ENTRIES_KEY,
  fetchBlogPosts,
  fetchLabEntries,
  normalizeBlogPost,
  normalizeLabEntry,
  type ApiBlogPost,
  type ApiLabEntry,
} from "@/lib/api/content";

const SWR_OPTS = { revalidateOnFocus: false, shouldRetryOnError: false } as const;

/**
 * The home page's pile of notes, kept current. The build bakes in every post
 * and lab entry it could see; a post or entry written in the admin since then
 * is added here from the content API, so it reaches the home page without a
 * rebuild. Shares its SWR cache with /blog and /lab.
 */
export default function NoteStackLive({ notes }: { notes: Note[] }) {
  const { data: posts } = useSWR<ApiBlogPost[]>(BLOG_POSTS_KEY, () => fetchBlogPosts(), SWR_OPTS);
  const { data: lab } = useSWR<ApiLabEntry[]>(LAB_ENTRIES_KEY, () => fetchLabEntries(), SWR_OPTS);

  const live = useMemo(() => {
    if (!posts?.length && !lab?.length) return notes;
    // Built notes are the baseline; a live copy overrides by href (admin
    // edits) and adds what the build never saw. Same rule as /blog and /lab.
    const blog = new Map(notes.filter((n) => n.kind === "Blog").map((n) => [n.href, n]));
    for (const p of posts ?? []) {
      const note = postNote(normalizeBlogPost(p));
      blog.set(note.href, { ...note, image: note.image ?? blog.get(note.href)?.image });
    }
    const labs = new Map(notes.filter((n) => n.kind === "Lab").map((n) => [n.href, n]));
    for (const e of lab ?? []) {
      const note = labNote(normalizeLabEntry(e));
      labs.set(note.href, note);
    }
    // A note carries its lab status in `meta` and its last update in `date`.
    const labOrder = sortLabEntries([...labs.values()].map((n) => ({ n, status: n.meta, updatedAt: n.date })));
    return [...sortPosts([...blog.values()]), ...labOrder.map((x) => x.n)];
  }, [notes, posts, lab]);

  // The pile keeps its own order state, so start a fresh pile when the set changes.
  return <NoteStack key={live.map((n) => n.href).join("|")} notes={live} />;
}
