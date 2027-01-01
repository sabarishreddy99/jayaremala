/**
 * gradeVITian's page registry: the one list of pages. The search palette, the nav,
 * the footer, the 404 grid, the explore-more block and (through
 * scripts/gen-gv-sitemap.mjs) the subdomain sitemap all read it, so a page added
 * once shows up everywhere it should.
 *
 * The list lives in `src/data/gradevitian/pages.json` so the sitemap script can
 * read it without a TypeScript loader. This module types it, and an entry that
 * doesn't fit fails the build instead of hiding behind a cast.
 */
import pagesData from "@/data/gradevitian/pages.json";

const CATEGORIES = ["Page", "Calculator", "Tool", "Reference", "Account", "Info"] as const;
export type GVCategory = (typeof CATEGORIES)[number];

export interface GVPage {
  title: string;
  description: string;
  href: string; // clean path (the mount-aware prefix is applied at navigation time)
  category: GVCategory;
  keywords?: string[];
  /** Only show when logged in / logged out, respectively. */
  auth?: "in" | "out";
  /** How the page reads in the nav, footer and explore-more block. */
  menu?: {
    label: string;
    /** One line under the label in the nav dropdown, the home toolkit and the 404 grid. */
    desc?: string;
    /** The explore-more nudge, when it differs from `desc`. */
    tease?: string;
    /** Marks a recently added feature (badge in nav/home). */
    isNew?: boolean;
  };
}

function checked(p: (typeof pagesData)[number]): GVPage {
  if (!(CATEGORIES as readonly string[]).includes(p.category)) {
    throw new Error(`pages.json: ${p.href} has unknown category "${p.category}"`);
  }
  if ("auth" in p && p.auth !== "in" && p.auth !== "out") {
    throw new Error(`pages.json: ${p.href} has unknown auth "${p.auth}"`);
  }
  return p as GVPage;
}

export const GV_PAGES: GVPage[] = pagesData.map(checked);

/** The registry entry a menu links to, with its menu copy. Fails the build if there is none. */
export function menuPage(href: string): GVPage & { menu: NonNullable<GVPage["menu"]> } {
  const page = GV_PAGES.find((p) => p.href === href && p.menu);
  if (!page?.menu) throw new Error(`pages.json has no menu entry for ${href}`);
  return { ...page, menu: page.menu };
}
