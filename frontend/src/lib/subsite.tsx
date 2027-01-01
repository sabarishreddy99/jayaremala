"use client";

import Link from "next/link";
import { useEffect, useState, type ComponentProps } from "react";

/**
 * A site that ships inside the portfolio's static export but is served from its
 * own subdomain (gradeVITian, VRF Bricks). The SAME HTML answers at two mount
 * points:
 *   - subdomain  gradevitian.jayaremala.com/gpa/     → clean paths ("/gpa/")
 *   - path form  jayaremala.com/gradevitian/gpa/     → prefixed paths
 *
 * Internal hrefs are written clean, because the subdomain is the canonical form
 * and the one the sitemap lists. These helpers add the prefix only when the page
 * is actually mounted under it, and send the path form to the subdomain.
 */
export interface Subsite {
  /** The route segment the site lives under in the export, e.g. "/gradevitian". */
  prefix: string;
  /** The subdomain origin, e.g. "https://gradevitian.jayaremala.com". */
  origin: string;
}

/** The site's prefix when `pathname` is under the path form, else "". */
export function mountPrefix(site: Subsite, pathname: string): string {
  return pathname === site.prefix || pathname.startsWith(`${site.prefix}/`) ? site.prefix : "";
}

/** `pathname` without the mount-point prefix: "/gradevitian/gpa/" → "/gpa/". */
export function stripPrefix(site: Subsite, pathname: string): string {
  return pathname.slice(mountPrefix(site, pathname).length) || "/";
}

/**
 * The prefix to put in front of a clean internal href. It starts as "" (clean,
 * matching the prerendered HTML so there's no hydration mismatch) and, after
 * mount, switches to the prefix only when the browser is under the path form.
 */
export function useSubsiteBase(site: Subsite): string {
  const [base, setBase] = useState("");
  useEffect(() => {
    // Deferred off the synchronous effect body. The prefix only affects link
    // hrefs, so a microtask delay is invisible, and it keeps this out of the
    // set-state-in-effect cascade the linter (rightly) warns about.
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) setBase(mountPrefix(site, window.location.pathname));
    });
    return () => {
      cancelled = true;
    };
  }, [site]);
  return base;
}

/** A next/link for a clean internal href. External or hash links (http…, mailto…, #…) pass through. */
export function SubsiteLink({ site, href, ...props }: ComponentProps<typeof Link> & { site: Subsite }) {
  const base = useSubsiteBase(site);
  const isInternal = typeof href === "string" && href.startsWith("/");
  return <Link href={isInternal ? `${base}${href}` : href} {...props} />;
}

/**
 * Canonicalize to the subdomain: the path form opened on the main domain
 * (jayaremala.com/gradevitian/…) bounces to the same page on the subdomain.
 * Never fires on the subdomain or localhost. Runs as a client effect rather than
 * a raw <script> tag: React doesn't execute inline scripts on the client, and the
 * `alternates.canonical` metadata already advertises the canonical URL to crawlers.
 */
export function SubsiteCanonicalRedirect({ site }: { site: Subsite }) {
  useEffect(() => {
    const h = location.hostname;
    if (h !== "jayaremala.com" && h !== "www.jayaremala.com") return;
    location.replace(`${site.origin}${stripPrefix(site, location.pathname)}${location.search}${location.hash}`);
  }, [site]);

  return null;
}
