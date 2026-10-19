import { getMergedPosts } from "@/lib/content/merged";
import BlogSectionDynamic from "@/components/blog/BlogSectionDynamic";
import BlogSwitcher from "@/components/blog/BlogSwitcher";
import { profile } from "@/data/profile";

export const metadata = {
  title: "Blog",
  description:
    "Technical writing on AI systems, ML infrastructure, distributed computing, and software craft by Jaya Sabarish Reddy Remala. Notes on building things that actually work.",
  alternates: { canonical: "https://jayaremala.com/blog" },
  openGraph: {
    type: "website" as const,
    url: "https://jayaremala.com/blog",
    title: "Blog | Jaya Sabarish Reddy Remala",
    description: "Notes on AI systems, ML infrastructure, distributed computing, and software craft.",
  },
};

export default async function BlogIndexPage() {
  // Build-time MDX posts — used as fallback if the API is unreachable
  const staticPosts = await getMergedPosts();

  return (
    <div className="mx-auto w-full max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl px-gutter xl:px-8 py-section">
      <header className="mb-rhythm">
        <p className="text-micro font-medium tracking-wide text-fg-subtle mb-2">
          Writing · Decoding WHY&apos;s
        </p>

        <div className="flex items-center justify-between gap-4 mb-2">
          <h1 className="display-serif display-md text-fg">My Scratchpad</h1>
          <BlogSwitcher
            posts={staticPosts.map((p) => ({ slug: p.slug, title: p.title, date: p.date }))}
          />
        </div>

        <p className="text-sm font-medium text-accent mb-3">
          Inspire <em className="not-italic text-fg-faint">n</em> [One]
        </p>

        {profile.page_blog && (
          <p className="text-sm text-fg-subtle max-w-xl leading-relaxed">
            {profile.page_blog}
          </p>
        )}
      </header>

      {/* BlogSectionDynamic fetches from API on the client; falls back to staticPosts */}
      <BlogSectionDynamic staticPosts={staticPosts} />

    </div>
  );
}
