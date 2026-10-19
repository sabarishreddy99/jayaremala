import { projects } from "@/data/projects";
import { profile } from "@/data/profile";
import ProjectsGrid from "@/components/portfolio/ProjectsGrid";
import PageShell from "@/components/portfolio/PageShell";

export const metadata = {
  title: "Projects",
  description:
    "Portfolio of AI systems, distributed infrastructure, and hackathon-winning projects, RAG pipelines, Edge AI inference on Snapdragon NPUs, and more.",
  alternates: { canonical: "https://jayaremala.com/projects" },
  openGraph: {
    type: "website" as const,
    url: "https://jayaremala.com/projects",
    title: "Projects | Jaya Sabarish Reddy Remala",
    description: "AI systems, distributed infrastructure, and hackathon-winning projects, RAG, Edge AI, LangGraph, FastAPI.",
  },
};

export default function ProjectsPage() {
  const featuredCount = projects.filter((p) => p.featured).length;
  const awardCount = projects.filter((p) => typeof p.award === "string" && p.award).length;

  return (
    <PageShell
      title="Projects"
      deck={profile.page_projects}
      facts={[
        `${projects.length} projects`,
        featuredCount > 0 && `${featuredCount} featured`,
        awardCount > 0 && `${awardCount} award-winning`,
      ]}
    >
      <ProjectsGrid projects={projects} />
    </PageShell>
  );
}
