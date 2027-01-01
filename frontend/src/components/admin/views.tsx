"use client";

import type { ReactNode } from "react";
import ContentBlogEditor from "@/components/admin/ContentBlogEditor";
import ContentLabEditor from "@/components/admin/ContentLabEditor";
import LabEditor from "@/components/admin/LabEditor";
import ContentQuotesEditor from "@/components/admin/ContentQuotesEditor";
import AvailabilityEditor from "@/components/admin/AvailabilityEditor";
import NowEditor from "@/components/admin/NowEditor";
import ProfileEditor from "@/components/admin/ProfileEditor";
import HeroStatsEditor from "@/components/admin/HeroStatsEditor";
import ExperienceEditor from "@/components/admin/ExperienceEditor";
import EducationEditor from "@/components/admin/EducationEditor";
import ProjectsEditor from "@/components/admin/ProjectsEditor";
import AppsEditor from "@/components/admin/AppsEditor";
import SpotlightsEditor from "@/components/admin/SpotlightsEditor";
import SkillsEditor from "@/components/admin/SkillsEditor";
import TestimonialsEditor from "@/components/admin/TestimonialsEditor";
import GalleryEditor from "@/components/admin/GalleryEditor";
import KnowledgeDataView from "@/components/admin/KnowledgeDataView";
import GradevitianPanel from "@/components/admin/GradevitianPanel";
import DeskHome from "@/components/admin/DeskHome";
import StructuredEditor from "@/components/admin/StructuredEditor";
import { AnalyticsView, type Period } from "@/components/admin/analytics/AnalyticsView";
import { BlogEditor } from "@/components/admin/BlogEditor";
import { QuotesEditor } from "@/components/admin/QuotesEditor";
import { SyncStatusPanel } from "@/components/admin/ops/SyncStatusPanel";
import { GoogleIntegrationsPanel } from "@/components/admin/ops/GoogleIntegrationsPanel";
import type { AdminStats } from "@/lib/admin/stats";

export const VIEW_GROUPS = ["Start", "Write", "Site content", "Insights", "System"] as const;

/** What a view may read from the dashboard around it. */
export interface ViewContext {
  stats: AdminStats;
  period: Period;
  activateView: (view: AdminView) => void;
  hasPat: boolean;
}

interface ViewDef {
  title: string;
  description: string;
  group: (typeof VIEW_GROUPS)[number];
  /** Where a writing tool saves: staged to GitHub, or straight to the content API. */
  route?: "GitHub" | "Live";
  render: (ctx: ViewContext) => ReactNode;
}

export type AdminView =
  | "desk" | "analytics" | "gradevitian" | "write-blog" | "write-lab" | "quotes"
  | "blog-api" | "lab" | "quotes-api" | "availability" | "now" | "data"
  | "sync" | "integrations" | "profile" | "hero-stats" | "spotlights"
  | "experience" | "education" | "projects" | "apps" | "skills"
  | "testimonials" | "gallery" | "stories" | "site-copy" | "case-studies";

/** Every admin view, in menu order: its title, menu group, route tag and body. */
export const VIEWS: Record<AdminView, ViewDef> = {
  desk: {
    title: "The desk",
    description: "Start something new, or pick up where you left off.",
    group: "Start",
    render: ({ stats, activateView, hasPat }) => (
      <DeskHome
        onOpen={activateView}
        hasPat={hasPat}
        numbers={[
          { label: "Visitors this week", value: stats.site_visitors.week.unique_visitors },
          { label: "Chats this week", value: stats.conversations.week.total_responses },
          { label: "Blog views", value: stats.blog.total_views },
        ]}
      />
    ),
  },
  "write-blog": {
    title: "Write a blog post",
    description: "Long-form MDX. Staged to GitHub, then live after the next publish and rebuild.",
    group: "Write",
    route: "GitHub",
    render: () => <BlogEditor />,
  },
  "write-lab": {
    title: "Write a lab update",
    description: "Document a build or a decision. Staged to GitHub, live after the next publish.",
    group: "Write",
    route: "GitHub",
    render: () => <LabEditor />,
  },
  "blog-api": {
    title: "Live blog posts",
    description: "Posts owned by the content API. A save shows in lists at once; the site then rebuilds so the post gets its own page (about 3 min).",
    group: "Write",
    route: "Live",
    render: () => <ContentBlogEditor />,
  },
  lab: {
    title: "Live lab entries",
    description: "Entries owned by the content API. A save shows in lists at once; the site then rebuilds for the entry's own page.",
    group: "Write",
    route: "Live",
    render: () => <ContentLabEditor />,
  },
  quotes: {
    title: "Quotes file",
    description: "Edit the quote collection in the repo. Staged to GitHub.",
    group: "Write",
    route: "GitHub",
    render: () => <QuotesEditor />,
  },
  "quotes-api": {
    title: "Live quotes",
    description: "Edit quotes stored in the content API. Saves go live immediately.",
    group: "Write",
    route: "Live",
    render: () => <ContentQuotesEditor />,
  },
  profile: {
    title: "Profile",
    description: "Update the biography, contact links, and positioning.",
    group: "Site content",
    render: () => <ProfileEditor />,
  },
  stories: {
    title: "Profile stories",
    description: "The hero, what a team gets, how you work, your origin story and what is still running. Avocado and MCP answer from all of it.",
    group: "Site content",
    render: () => (
      <StructuredEditor
        file="backend/data/knowledge/profile.json"
        keys={["hero", "hire", "opinions", "why", "hopeMolecules", "shipped", "shippedLabel", "shippedNote", "avocadoPreview", "award", "heroStatsLabel"]}
        sections={{
          hero: { title: "Hero", hint: "The first thing visitors read on the home page." },
          hire: { title: "What your team gets", hint: "Each need, the number that proves it, and how it was done." },
          opinions: { title: "How I work", hint: "Principles and don'ts." },
          why: { title: "Why I build", hint: "The origin story and its artifact." },
          hopeMolecules: { title: "What I optimize for" },
          shipped: { title: "Still running", hint: "Products that are still live, oldest first." },
          avocadoPreview: { title: "Avocado preview", hint: "The questions and answers that cycle in the hero card." },
        }}
      />
    ),
  },
  "site-copy": {
    title: "Site copy",
    description: "Page names, what each page holds, and the home page's section headings. Avocado uses the page map to send people to the right place.",
    group: "Site content",
    render: () => (
      <StructuredEditor
        file="backend/data/knowledge/site.json"
        keys={["pages", "home"]}
        sections={{
          pages: { title: "Pages", hint: "Name, one-line description and what each page holds. Used by the menu, the page map and Avocado." },
          home: { title: "Home page sections", hint: "Section names, blurbs and the 'next' link labels." },
        }}
      />
    ),
  },
  now: {
    title: "Now page",
    description: "Keep the short public update about current work fresh.",
    group: "Site content",
    render: () => <NowEditor />,
  },
  "hero-stats": {
    title: "Hero metrics",
    description: "Maintain the proof points shown near the homepage hero.",
    group: "Site content",
    render: () => <HeroStatsEditor />,
  },
  spotlights: {
    title: "Spotlights",
    description: "Choose the work featured most prominently on the homepage.",
    group: "Site content",
    render: () => <SpotlightsEditor />,
  },
  experience: {
    title: "Experience",
    description: "Maintain roles, companies, dates, and impact statements.",
    group: "Site content",
    render: () => <ExperienceEditor />,
  },
  education: {
    title: "Education",
    description: "Update degrees, institutions, and academic highlights.",
    group: "Site content",
    render: () => <EducationEditor />,
  },
  projects: {
    title: "Projects",
    description: "Manage project stories, links, awards, and featured state.",
    group: "Site content",
    render: () => <ProjectsEditor />,
  },
  apps: {
    title: "Hosted apps",
    description: "Maintain the live products listed on the portfolio.",
    group: "Site content",
    render: () => <AppsEditor />,
  },
  skills: {
    title: "Skills",
    description: "Organize the tools and capabilities shown across the site.",
    group: "Site content",
    render: () => <SkillsEditor />,
  },
  testimonials: {
    title: "Testimonials",
    description: "Maintain sourced recommendations and attribution.",
    group: "Site content",
    render: () => <TestimonialsEditor />,
  },
  gallery: {
    title: "Gallery",
    description: "Upload, caption, order, and publish portfolio imagery.",
    group: "Site content",
    render: () => <GalleryEditor />,
  },
  "case-studies": {
    title: "Case studies",
    description: "The case-study cards and their links. The deck text itself is read from the published deck at build time.",
    group: "Site content",
    render: () => <StructuredEditor file="backend/data/knowledge/case-studies.json" />,
  },
  analytics: {
    title: "Analytics",
    description: "See how people find, read, and use the portfolio.",
    group: "Insights",
    render: ({ stats, period }) => <AnalyticsView stats={stats} period={period} />,
  },
  gradevitian: {
    title: "gradeVITian",
    description: "Review student-tool activity, content, and moderation.",
    group: "Insights",
    render: () => <GradevitianPanel />,
  },
  sync: {
    title: "Content sync",
    description: "Check whether the website and Avocado share current content.",
    group: "System",
    render: () => <SyncStatusPanel />,
  },
  availability: {
    title: "Availability",
    description: "Control the availability status shown to visitors.",
    group: "System",
    render: () => <AvailabilityEditor />,
  },
  integrations: {
    title: "Integrations",
    description: "Manage Google access, resume sync, and digest delivery.",
    group: "System",
    render: () => <GoogleIntegrationsPanel />,
  },
  data: {
    title: "Raw JSON",
    description: "Inspect the generated knowledge data without editorial formatting.",
    group: "System",
    render: () => <KnowledgeDataView />,
  },
};
