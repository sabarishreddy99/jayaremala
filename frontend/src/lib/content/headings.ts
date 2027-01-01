import type { Heading } from "@/components/blog/TableOfContents";

/** The h2/h3 outline of a post or lab entry's markdown, for the table of contents. */
export function extractHeadings(markdown: string): Heading[] {
  return [...markdown.matchAll(/^(#{2,3})\s+(.+)$/gm)].map(([, hashes, text]) => ({
    level: hashes.length as 2 | 3,
    text: text.trim(),
    id: text.trim().toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-"),
  }));
}
