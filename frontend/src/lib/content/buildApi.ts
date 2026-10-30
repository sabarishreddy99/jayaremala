/**
 * Build-time reads from the content API — the posts and lab entries written in
 * the admin, which have no MDX file and so exist only there.
 *
 * Locally the API is optional: when it is down the build carries on with the
 * MDX files alone. In CI (`REQUIRE_CONTENT_API=1`, set by deploy.yml) an
 * unreachable API fails the build instead, because a silent fallback ships a
 * site where every live post is missing its page, sitemap and feed entry while
 * the admin reports it published.
 *
 * Server-only. Retries cover a cold or briefly busy backend.
 */
const API = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "") ?? "http://localhost:8000";
const REQUIRED = process.env.REQUIRE_CONTENT_API === "1";

const ATTEMPTS = 3;
const TIMEOUT_MS = 15_000;

/** The parsed body, or null for a 404 (the entry does not exist). Any other
 *  failure is null locally and a thrown error when the API is required. */
export async function fetchBuildContent<T>(path: string): Promise<T | null> {
  let lastError = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) return null;
      lastError = `HTTP ${res.status}`;
    } catch (e) {
      lastError = (e as Error).message;
    }
    if (attempt < ATTEMPTS) await new Promise((r) => setTimeout(r, attempt * 2000));
  }
  if (REQUIRED) {
    throw new Error(
      `Content API unreachable at build time (${API}${path}: ${lastError}). ` +
      "Live posts would ship without their pages, so the build stops here.",
    );
  }
  return null;
}
