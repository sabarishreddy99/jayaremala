import type { ReactNode } from "react";
import { menuPage } from "@/lib/gradevitian/pages";

/**
 * How gradeVITian's feature pages are laid out in the nav (categorical
 * dropdowns), footer (link columns), home page (grouped toolkit), 404 grid and
 * explore-more block. This file owns the grouping, the order and the icons; every
 * label and line of copy comes from the page registry (lib/gradevitian/pages.ts),
 * so a page is named in one place. A href here with no registry entry fails the
 * build.
 */
export interface GVFeature {
  href: string;
  label: string;
  desc: string;
  /** The explore-more nudge. */
  tease: string;
  icon: ReactNode;
  /** Marks a recently added feature (badge in nav/home). */
  isNew?: boolean;
}
export interface GVGroup {
  label: string;
  /** One-line description of the category (shown on home). */
  blurb: string;
  items: GVFeature[];
}

function feature(href: string, icon: ReactNode): GVFeature {
  const { menu } = menuPage(href);
  if (!menu.desc) throw new Error(`pages.json: ${href} needs a menu desc to sit in a nav group`);
  return { href, label: menu.label, desc: menu.desc, tease: menu.tease ?? menu.desc, icon, isNew: menu.isNew };
}

const link = (href: string) => ({ label: menuPage(href).menu.label, href });

const ic = {
  width: 18, height: 18, viewBox: "0 0 24 24", fill: "none",
  stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
};

export const GV_GROUPS: GVGroup[] = [
  {
    label: "Tools",
    blurb: "The numbers every VITian reaches for at exam season.",
    items: [
      feature("/gpa", <svg {...ic}><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M8 6h8M8 10h2M8 14h2M8 18h2M14 10h2M14 14h2v4h-2z" /></svg>),
      feature("/cgpa", <svg {...ic}><path d="M3 3v18h18" /><rect x="7" y="12" width="3" height="6" /><rect x="12" y="8" width="3" height="10" /><rect x="17" y="5" width="3" height="13" /></svg>),
      feature("/grade-predictor", <svg {...ic}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /></svg>),
      feature("/cgpa-estimator", <svg {...ic}><path d="M3 17 9 11l4 4 8-8" /><path d="M16 7h5v5" /></svg>),
      feature("/attendance", <svg {...ic}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4" /></svg>),
    ],
  },
  {
    label: "Planning",
    blurb: "Plan ahead and chase your goals, saved to your account.",
    items: [
      feature("/planner", <svg {...ic}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></svg>),
      feature("/cgpa-goal", <svg {...ic}><path d="M12 2l2.4 7.4H22l-6 4.4 2.3 7.2L12 16.6 5.7 21l2.3-7.2-6-4.4h7.6z" /></svg>),
    ],
  },
  {
    label: "Rulebook",
    blurb: "VIT's official rules, and a way to just ask.",
    items: [
      feature("/rules", <svg {...ic}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>),
      feature("/ask", <svg {...ic}><path d="M12 3l1.6 4.6L18 9.2l-4.4 1.6L12 15l-1.6-4.2L6 9.2l4.4-1.6z" /><path d="M19 14.5l.8 2.2 2.2.8-2.2.8L19 20.5l-.8-2.2-2.2-.8 2.2-.8z" /></svg>),
    ],
  },
];

/** Footer-only link columns (account + legal) appended after the feature groups. */
export const GV_FOOTER_LINKS: { title: string; links: { label: string; href: string }[] }[] = [
  { title: "gradeVITian", links: [link("/account"), link("/feedback")] },
  { title: "Legal", links: [link("/privacy"), link("/terms")] },
];
