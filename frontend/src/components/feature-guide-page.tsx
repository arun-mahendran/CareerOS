import { Link } from "@tanstack/react-router";
import { FEATURE_GUIDES, type FeatureGuide } from "@/lib/feature-guides";

export function FeatureGuidePage({ guide }: { guide: FeatureGuide }) {
  return (
    <main id="main-content" className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-6 sm:py-16">
      <nav aria-label="Breadcrumb" className="mb-8 text-sm text-muted-foreground">
        <Link to="/" className="rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">CareerOS</Link>
        <span aria-hidden="true" className="px-2">/</span>
        <span>Features</span>
      </nav>

      <header className="max-w-3xl">
        <p className="eyebrow">CareerOS feature guide</p>
        <h1 className="mt-3 text-balance font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">{guide.h1}</h1>
        <p className="mt-5 text-pretty text-base leading-7 text-muted-foreground sm:text-lg">{guide.intro}</p>
        <a href={guide.appHref} className="mt-7 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          {guide.ctaLabel}
        </a>
      </header>

      <div className="mt-12 grid gap-8 border-t pt-8 sm:mt-14 sm:gap-10 sm:pt-10">
        {guide.sections.map((section, index) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Step {index + 1}</p>
            <h2 id={`${section.id}-title`} className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">{section.title}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph} className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground sm:text-base">{paragraph}</p>)}
            {section.example && (
              <aside className="mt-5 max-w-3xl rounded-xl border bg-surface p-4 sm:p-5">
                <h3 className="text-sm font-semibold">Example</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{section.example}</p>
              </aside>
            )}
          </section>
        ))}
      </div>

      <section aria-labelledby="related-guides-title" className="mt-12 border-t pt-8 sm:mt-14 sm:pt-10">
        <h2 id="related-guides-title" className="text-xl font-semibold tracking-tight">Explore more CareerOS guides</h2>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {FEATURE_GUIDES.filter((related) => related.slug !== guide.slug).slice(0, 3).map((related) => (
            <li key={related.slug}>
              <a href={`/features/${related.slug}`} className="inline-flex min-h-10 items-center rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{related.h1}</a>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10 rounded-2xl border bg-card p-5 shadow-soft sm:mt-12 sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight">Put this into practice</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Open the CareerOS workspace to use this feature with your own career goals and information.</p>
        <a href={guide.appHref} className="mt-5 inline-flex min-h-10 items-center justify-center rounded-lg border bg-background px-4 py-2 text-sm font-semibold transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{guide.ctaLabel}</a>
      </section>
    </main>
  );
}
