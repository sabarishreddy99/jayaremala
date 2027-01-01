import { readStored, writeStored } from "@/lib/hooks";

const KEY = "jaya_vid";

/** Returns a stable per-device UUID stored in localStorage (key: "jaya_vid").
 *  Used by SiteTracker and ChatInterface so site-visit and chat stats both
 *  count devices individually, not shared-IP networks.
 */
export function getOrCreateVisitorId(): string {
  const existing = readStored(KEY);
  if (existing) return existing;
  writeStored(
    KEY,
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36),
  );
  // Read back: with storage blocked nothing was kept, and "" is sent rather
  // than a fresh id per call, which would count one device many times.
  return readStored(KEY) ?? "";
}
