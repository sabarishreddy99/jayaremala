import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { sortLabEntries } from "./sort";

const CONTENT_DIR = path.join(process.cwd(), "src", "content", "lab");

export type LabStatus = "active" | "shipped" | "paused";

export interface LabLink {
  label: string;
  url: string;
}

export interface LabFrontmatter {
  title: string;
  status: LabStatus;
  description: string;
  startedAt: string;
  updatedAt: string;
  tech: string[];
  links?: LabLink[];
}

export interface LabMeta extends LabFrontmatter {
  slug: string;
}

export interface LabEntry extends LabMeta {
  content: string;
}

function readLabEntry(slug: string): { meta: LabMeta; content: string } {
  const raw = fs.readFileSync(path.join(CONTENT_DIR, `${slug}.mdx`), "utf8");
  const { data, content } = matter(raw);
  const meta: LabMeta = {
    slug,
    title: data.title ?? slug,
    status: (data.status ?? "active") as LabStatus,
    description: data.description ?? "",
    startedAt: data.startedAt ?? "",
    updatedAt: data.updatedAt ?? "",
    tech: data.tech ?? [],
    links: data.links ?? undefined,
  };
  return { meta, content };
}

export function getAllLabEntries(): LabMeta[] {
  return sortLabEntries(getAllLabSlugs().map((slug) => readLabEntry(slug).meta));
}

export function getLabEntryBySlug(slug: string): LabEntry | null {
  if (!fs.existsSync(path.join(CONTENT_DIR, `${slug}.mdx`))) return null;
  const { meta, content } = readLabEntry(slug);
  return { ...meta, content };
}

export function getAllLabSlugs(): string[] {
  if (!fs.existsSync(CONTENT_DIR)) return [];
  return fs
    .readdirSync(CONTENT_DIR)
    .filter((f) => f.endsWith(".mdx"))
    .map((f) => f.replace(/\.mdx$/, ""));
}
