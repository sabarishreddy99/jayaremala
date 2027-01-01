import { Geist, Geist_Mono, Source_Serif_4, Playfair_Display, EB_Garamond, Roboto, Cormorant_Garamond, Inter, Instrument_Sans } from "next/font/google";

/**
 * Every typeface the three sites use, as CSS variables on <html>. Shared by the
 * root layout and global-error, which replaces that layout's <html>.
 */
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  weight: ["300", "400", "600"],
  style: ["normal", "italic"],
});
// Playfair Display — the serif brand wordmark ("Jaya") in Nav/Footer, used
// directly via var(--font-playfair). NOT the h1 heading face (that's Inter).
const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});
const ebGaramond = EB_Garamond({
  variable: "--font-eb-garamond",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
});
const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
  weight: ["300", "400", "500", "700", "900"],
  style: ["normal", "italic"],
});
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  style: ["normal", "italic"],
});
// Inter grotesque — bound to --font-display, the heading face
// (Helvetica-grotesque feel). This is what h1 actually renders.
const inter = Inter({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800", "900"],
});
// Instrument Sans — the portfolio's system voice (bound in globals.css under
// `html:has(.portfolio)`). Replaces Roboto there; gradeVITian and VRF Bricks
// keep their own faces.
const instrumentSans = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const fontVariables = [
  geistSans, geistMono, sourceSerif, playfair, ebGaramond, roboto, cormorant, inter, instrumentSans,
].map((f) => f.variable).join(" ");
