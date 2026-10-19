import type { Metadata } from "next";
import McpExplorer from "@/components/portfolio/McpExplorer";

const SITE_URL = "https://jayaremala.com";

export const metadata: Metadata = {
  title: "MCP · Connect your LLM to my work | Jaya Sabarish Reddy Remala",
  description:
    "A public Model Context Protocol server exposing Jaya's portfolio as read-only tools. Connect Claude Desktop or Cursor and let your own AI query his experience, projects, and availability.",
  alternates: { canonical: `${SITE_URL}/mcp` },
  openGraph: {
    type: "website",
    url: `${SITE_URL}/mcp`,
    title: "MCP | Connect your LLM to my work",
    description:
      "Public MCP server exposing Jaya's portfolio as read-only tools for Claude Desktop / Cursor.",
    siteName: "Jaya Sabarish Reddy Remala",
  },
};

export default function McpPage() {
  return (
    <div className="mx-auto w-full max-w-4xl px-gutter py-section">
      <header className="mb-10">
        <p className="text-micro font-medium tracking-wide text-fg-subtle mb-2">
          Model Context Protocol
        </p>
        <h1 className="display-serif display-md text-fg">
          Connect your own LLM to my work
        </h1>
        <p className="mt-3 text-sm text-fg-muted leading-relaxed max-w-2xl">
          This site runs a public <strong className="text-fg">MCP server</strong>, the open standard
          for giving AI assistants tools. Add it to Claude Desktop or Cursor and your model can query
          my experience, projects, skills, and availability directly, grounded in real data. The tools
          are <strong className="text-fg">read-only</strong> and make no LLM calls of their own. Your
          model does the reasoning. Try them live below.
        </p>
      </header>

      <McpExplorer />
    </div>
  );
}
