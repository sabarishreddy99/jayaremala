import { education } from "@/data/education";
import { profile } from "@/data/profile";

export const metadata = {
  title: "Education",
  description:
    "B.S. Computer Science, NYU Tandon School of Engineering. Academic foundation in distributed systems, machine learning, and software engineering.",
  alternates: { canonical: "https://jayaremala.com/education" },
  openGraph: {
    type: "website" as const,
    url: "https://jayaremala.com/education",
    title: "Education | Jaya Sabarish Reddy Remala",
    description: "NYU Tandon School of Engineering, Computer Science. Academic foundation in AI and distributed systems.",
  },
};

export default function EducationPage() {
  const primaryEdu   = education[0];
  const primaryGPA   = primaryEdu?.gpa;
  const gradYear     = primaryEdu?.end?.split(" ").pop() ?? "";

  return (
    <div className="mx-auto w-full max-w-4xl lg:max-w-5xl xl:max-w-6xl px-gutter xl:px-8 py-section">

      {/* Header */}
      <header className="mb-rhythm relative">
        {/* Decorative bloom */}
        <div
          className="absolute -top-8 -right-8 w-72 h-72 rounded-full blur-3xl pointer-events-none -z-10"
          style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--accent) 12%, transparent) 0%, color-mix(in srgb, var(--accent) 6%, transparent) 60%, transparent 100%)" }}
          aria-hidden
        />

        <p className="text-micro font-medium tracking-wide text-fg-subtle mb-3">Background · Academia</p>

        {/* Title with gradient glyph */}
        <div className="flex items-baseline gap-4 mb-2">
          <h1 className="display-serif display-md text-fg">Education</h1>
        </div>

        {profile.page_education && (
          <p className="text-sm text-fg-subtle max-w-xl leading-relaxed mb-4">
            {profile.page_education}
          </p>
        )}

        {/* Stat chips */}
        <div className="flex flex-wrap gap-2 mt-4">
          {primaryGPA && (
            <span className="inline-flex items-center gap-1.5 text-micro font-semibold text-fg bg-surface-raised border border-border rounded-full px-3 py-1">
              <span className="w-1.5 h-1.5 rounded-full bg-fg" />
              GPA {primaryGPA}
            </span>
          )}
          {gradYear && (
            <span className="inline-flex items-center text-micro font-medium text-fg-muted bg-surface border border-border rounded-full px-3 py-1">
              Class of {gradYear}
            </span>
          )}
          <span className="inline-flex items-center text-micro font-medium text-fg-muted bg-surface border border-border rounded-full px-3 py-1">
            {education.length} institution{education.length !== 1 ? "s" : ""}
          </span>
        </div>
      </header>

      {/* Timeline */}
      <div className="relative">
        {/* Vertical line */}
        <div className="absolute left-0 top-3 bottom-3 w-px bg-gradient-to-b from-border dark:from-fg to-border" />

        <div className="space-y-10">
          {education.map((edu, i) => (
            <div key={i} className="pl-8 sm:pl-10 relative">
              {/* Timeline dot */}
              <div className="flex absolute left-0 top-3 -translate-x-1/2 w-3 h-3 rotate-45 bg-surface border-2 border-fg ring-2 ring-surface-raised dark:ring-fg" />

              <div className="group relative rounded-card border border-border bg-surface p-6 sm:p-7 hover:border-border-strong transition-all overflow-hidden card-lift">
                {/* Hover sweep */}
                <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-fg to-fg origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300" />
                {/* Corner bracket accents */}
                <svg className="absolute top-2.5 left-2.5 text-border/50 group-hover:text-fg/40 transition-colors duration-200 pointer-events-none" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden>
                  <path d="M9 1 L1 1 L1 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                <svg className="absolute bottom-2.5 right-2.5 text-border/50 group-hover:text-fg/40 transition-colors duration-200 pointer-events-none" width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden>
                  <path d="M1 9 L9 9 L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>

                {/* Meta column beside the highlights once the card is wide enough */}
                <div className={`lg:grid lg:gap-x-8 xl:gap-x-10 ${edu.highlights && edu.highlights.length > 0 ? "lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]" : ""}`}>
                  <div className="lg:self-start">
                    {/* Top row: institution + period */}
                    <div className="flex flex-wrap items-start justify-between gap-3 mb-1 lg:block lg:mb-0">
                      <div>
                        <h2 className="text-base font-bold text-fg leading-tight">
                          {edu.institution}
                        </h2>
                        <p className="text-xs text-fg-faint mt-0.5">{edu.school}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0 lg:flex-row lg:flex-wrap lg:items-center lg:mt-3">
                        <span className="rounded-full border border-border px-3 py-0.5 text-micro font-medium text-fg-muted whitespace-nowrap">
                          {edu.start} – {edu.end}
                        </span>
                        {edu.gpa && (
                          <span className="rounded-sm bg-surface-raised border border-border px-3 py-0.5 text-micro font-semibold text-fg whitespace-nowrap">
                            GPA {edu.gpa}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Degree + location row */}
                    <div className="flex flex-wrap items-center gap-3 mt-3 mb-1 lg:mb-0">
                      <p className="text-sm font-semibold text-accent">
                        {edu.degree}, {edu.field}
                      </p>
                      <span className="flex items-center gap-1 text-micro text-fg-faint">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0">
                          <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/>
                          <circle cx="12" cy="10" r="3"/>
                        </svg>
                        {edu.location}
                      </span>
                    </div>
                  </div>

                  {/* Highlights */}
                  {edu.highlights && edu.highlights.length > 0 && (
                    <ul className="mt-4 space-y-2.5 border-t border-border-subtle pt-4 max-w-[76ch] lg:mt-0 lg:border-t-0 lg:pt-0">
                      {edu.highlights.map((h, j) => {
                        const isAward = h.toLowerCase().includes("award") || h.toLowerCase().includes("outstanding") || h.toLowerCase().includes("winner");
                        return (
                          <li key={j} className="flex items-start gap-2.5 text-sm text-fg-muted leading-relaxed">
                            <span className={`mt-[7px] h-1.5 w-1.5 flex-shrink-0 rounded-full ${isAward ? "bg-fg" : "bg-border-strong"}`} />
                            <span className="min-w-0 break-words">{isAward ? <span className="font-medium text-fg">{h}</span> : h}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
