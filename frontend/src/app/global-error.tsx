"use client";

import { fontVariables } from "./fonts";
import "./globals.css";
import { readStored, useClientValue } from "@/lib/hooks";
import ErrorNotice from "@/components/portfolio/ErrorNotice";

// The root layout's pre-paint script sets data-theme and the dark class on
// <html>. This page replaces that <html>, so it reads the same two choices.
function storedTheme(): string {
  const theme = readStored("color-theme") || "midnight";
  const mode = readStored("theme");
  const dark = mode === "dark" || ((!mode || mode === "system") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return dark ? `${theme} dark` : theme;
}

/** The root layout itself threw (or a page outside a segment boundary, like
 *  /chat). It stands in for the whole document, so it brings its own <html>. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const [theme, dark] = useClientValue(storedTheme, "midnight").split(" ");
  return (
    <html lang="en" data-theme={theme} className={`${fontVariables} h-full antialiased${dark ? " dark" : ""}`}>
      <body className="min-h-full flex flex-col bg-bg text-fg">
        <title>Something went wrong | Jaya Sabarish Reddy Remala</title>
        <main className="portfolio flex-1">
          <ErrorNotice onRetry={reset} />
        </main>
      </body>
    </html>
  );
}
