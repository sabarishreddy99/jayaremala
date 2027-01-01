import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { sortPosts } from "./sort";

const CONTENT_DIR = path.join(process.cwd(), "src", "content", "blog");

export interface PostFrontmatter {
  title: string;
  date: string;
  publishedAt?: string;
  description: string;
  tags: string[];
  readingTime: number;
  image?: string;
}

export interface PostMeta extends PostFrontmatter {
  slug: string;
}

export interface Post extends PostMeta {
  content: string;
}

function readPost(slug: string): { meta: PostMeta; content: string } {
  const raw = fs.readFileSync(path.join(CONTENT_DIR, `${slug}.mdx`), "utf8");
  const { data, content } = matter(raw);
  const toStr = (v: unknown) =>
    v instanceof Date ? v.toISOString().slice(0, 10) : (v as string) ?? "";
  const wordCount = raw.split(/\s+/).filter(Boolean).length;
  const meta: PostMeta = {
    slug,
    title: data.title ?? slug,
    date: toStr(data.date),
    publishedAt: data.publishedAt ? toStr(data.publishedAt) : undefined,
    description: data.description ?? "",
    tags: data.tags ?? [],
    readingTime: Math.max(1, Math.ceil(wordCount / 200)),
    image: data.image ?? undefined,
  };
  return { meta, content };
}

/** Every MDX post, newest first (the same order as the merged list). */
export function getAllPosts(): PostMeta[] {
  return sortPosts(getAllSlugs().map((slug) => readPost(slug).meta));
}

export function getPostBySlug(slug: string): Post | null {
  if (!fs.existsSync(path.join(CONTENT_DIR, `${slug}.mdx`))) return null;
  const { meta, content } = readPost(slug);
  return { ...meta, content };
}

export function getAllSlugs(): string[] {
  if (!fs.existsSync(CONTENT_DIR)) return [];
  return fs
    .readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith(".mdx"))
    .map((f) => f.replace(/\.mdx$/, ""));
}
