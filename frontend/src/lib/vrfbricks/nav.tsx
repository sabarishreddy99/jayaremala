import type { ReactNode } from "react";
import type { T } from "@/data/vrfbricks/copy";
import pages from "@/data/vrfbricks/pages.json";

/**
 * VRF Bricks navigation: the nav, the mobile drawer, the footer and the 404
 * recovery grid all map over this one list, so a page added here appears
 * everywhere automatically.
 *
 * The pages themselves (href, label, one-line description, sitemap priority)
 * live in `src/data/vrfbricks/pages.json`, the one registry that
 * scripts/gen-vrf-sitemap.mjs also reads. This file adds the icons; a page with
 * no icon fails the build.
 *
 * Hrefs are written CLEAN ("/bricks/"). `VRFLink` prepends the "/vrfbricks"
 * prefix only when the page is mounted under the main domain.
 */
export interface VRFNavItem {
  href: string;
  label: T;
  /** One line, shown under the label in the desktop dropdown and drawer. */
  desc: T;
  icon: ReactNode;
}

const ic = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const ICONS: Record<string, ReactNode> = {
  "/": (
    <svg {...ic}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9 21v-6h6v6" />
    </svg>
  ),
  "/bricks/": (
    <svg {...ic}>
      <rect x="2" y="6" width="9" height="5.5" rx="0.5" />
      <rect x="13" y="6" width="9" height="5.5" rx="0.5" />
      <rect x="7.5" y="13" width="9" height="5.5" rx="0.5" />
    </svg>
  ),
  "/why-fly-ash/": (
    <svg {...ic}>
      <path d="M12 3v18" />
      <path d="M5 8H3l3-5 3 5H7" />
      <path d="M17 8h-2l3-5 3 5h-2" />
      <path d="M3 21h18" />
      <path d="M6 3v5M18 3v5" />
    </svg>
  ),
  "/delivery/": (
    <svg {...ic}>
      <path d="M1 4h13v12H1z" />
      <path d="M14 8h4l3 3v5h-7V8z" />
      <circle cx="5.5" cy="18.5" r="2" />
      <circle cx="17.5" cy="18.5" r="2" />
    </svg>
  ),
  "/visit/": (
    <svg {...ic}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
};

export const VRF_NAV: VRFNavItem[] = pages.map(({ href, label, desc }) => {
  const icon = ICONS[href];
  if (!icon) throw new Error(`lib/vrfbricks/nav.tsx has no icon for ${href}`);
  return { href, label, desc, icon };
});
