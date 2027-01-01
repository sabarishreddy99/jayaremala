import type { Metadata, Viewport } from "next";
// Fonts before globals.css: its [data-theme] rules re-point --font-display
// with the same specificity as the font classes, so source order decides.
import { fontVariables } from "./fonts";
import "./globals.css";
import ThemeProvider from "@/components/ui/ThemeProvider";
import SiteTracker from "@/components/portfolio/SiteTracker";
import PWARegister from "@/components/ui/PWARegister";

const SITE_URL = "https://jayaremala.com";
const SITE_TITLE = "Jaya Sabarish Reddy Remala | Software Engineer";
const SITE_DESC =
  "Software Engineer specializing in Agentic AI, distributed systems, and production ML infrastructure. Qualcomm Edge AI Hackathon Winner. NYU Tandon CS.";
const OG_IMAGE = `${SITE_URL}/og-image.png`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s | Jaya Sabarish Reddy Remala",
  },
  description: SITE_DESC,
  authors: [{ name: "Jaya Sabarish Reddy Remala", url: SITE_URL }],
  creator: "Jaya Sabarish Reddy Remala",
  keywords: [
    "Software Engineer", "Jaya Sabarish Reddy Remala", "Jaya Remala",
    "Agentic AI", "RAG", "LangGraph", "FastAPI", "Distributed Systems",
    "Machine Learning", "LLM", "NYU", "Qualcomm Hackathon", "Python",
    "Edge AI", "Production ML", "AI Infrastructure",
  ],
  alternates: {
    canonical: SITE_URL,
    types: { "application/rss+xml": `${SITE_URL}/feed.xml` },
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    title: SITE_TITLE,
    description: SITE_DESC,
    siteName: "Jaya Sabarish Reddy Remala",
    locale: "en_US",
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: SITE_TITLE }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESC,
    images: [OG_IMAGE],
    creator: "@jayaremala",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 },
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, title: "Jaya Remala", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    // Match the actual --bg tokens so the browser chrome blends with the page.
    { media: "(prefers-color-scheme: light)", color: "#fefefb" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontVariables} h-full antialiased`}
    >
      <head>
        {/* Anti-FOUC: apply data-theme + dark class before first paint so bg never flashes white */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('color-theme')||'midnight';document.documentElement.setAttribute('data-theme',t);var d=localStorage.getItem('theme');if(d==='dark'||((!d||d==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}}catch(e){}` }} />
      </head>
      <body className="min-h-full flex flex-col bg-bg text-fg">
        <div hidden dangerouslySetInnerHTML={{ __html: `<!--
impeccable direction contract · seed 5f636ff2 · surface: / (home) · mode: persuade

THESIS: This engineer is legible through the places his software was deployed, not
through a list of skills. Refuses the reverse-chronological career timeline.

OWN-WORLD: Unchanged. Editorial newsprint, Three Voices, ink-on-paper primaries,
Signal Indigo for live state only, three corners, two easing curves.

STORY: A recruiter sees five real deployment sites, each with the people it served
on the left and the system it took on the right, and books a call.

FIRST VIEWPORT: Hero unchanged - Garamond headline left, handwritten annotation
field right, ink pill on Schedule a call. The spine announces itself at the first
dateline below the fold: KAVALI, NELLORE / 2020, one named user.

FORM: Field Notes - deployment sites in shipping order. Index 5 of 7 on the ranked
list; dealt by the roll and locked by the user.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
-->` }} />
        <ThemeProvider>
          <SiteTracker />
          <PWARegister />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
