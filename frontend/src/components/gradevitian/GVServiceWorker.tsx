"use client";

import { useEffect } from "react";
import { mountPrefix } from "@/lib/subsite";
import { GV_SITE } from "@/lib/gradevitian/seo";

/**
 * Registers the gradeVITian service worker so the site is installable as a PWA.
 *
 * Scope-aware: on the production subdomain the app lives at the root ("/cgpa",
 * "/gpa", …) and nginx also exposes the worker at "/sw.js", so we register there
 * with root scope. On the path-form mount (/gradevitian/…) we register the worker
 * from its real public path with that narrower scope. Skipped on localhost so the
 * dev server's HMR is never shadowed by a cache.
 */
export default function GVServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const host = location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return;

    const base = mountPrefix(GV_SITE, location.pathname);
    navigator.serviceWorker.register(`${base}/sw.js`, { scope: `${base}/` }).catch(() => {
      /* Non-fatal: install prompt simply won't be offered. */
    });
  }, []);

  return null;
}
