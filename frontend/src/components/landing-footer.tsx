import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Logo } from "@/components/brand";

const footerLinkClass =
  "inline-flex min-h-9 items-center rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <nav className="careeros-footer-column" aria-label={`${title} links`}>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <ul className="mt-3 space-y-1">{children}</ul>
    </nav>
  );
}

export function LandingFooter() {
  return (
    <footer className="border-t bg-background">
      <div className="mx-auto max-w-6xl px-5 pt-14 pb-8 sm:px-6">
        <div className="careeros-footer-grid">
          <section className="careeros-footer-brand" aria-label="About CareerOS">
            <Logo />
            <p className="mt-5 font-display text-2xl font-bold leading-tight tracking-tight sm:text-[1.75rem]">
              <span className="block whitespace-nowrap">A smarter way to</span>
              <span className="block whitespace-nowrap text-gradient">shape your career.</span>
            </p>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
              Your AI-powered career workspace to discover opportunities, build skills and move
              forward with confidence.
            </p>
          </section>

          <FooterColumn title="Explore">
            <li>
              <Link to="/jobs" className={footerLinkClass}>
                Job opportunities
              </Link>
            </li>
            <li>
              <Link to="/companies" className={footerLinkClass}>
                Companies
              </Link>
            </li>
            <li>
              <Link to="/applications" className={footerLinkClass}>
                Application tracking
              </Link>
            </li>
          </FooterColumn>

          <FooterColumn title="Career Tools">
            <li>
              <Link to="/resumes" className={footerLinkClass}>
                Resume optimizer
              </Link>
            </li>
            <li>
              <Link to="/skills" className={footerLinkClass}>
                Skill gaps
              </Link>
            </li>
            <li>
              <Link to="/roadmap" className={footerLinkClass}>
                Career roadmap
              </Link>
            </li>
            <li>
              <Link to="/learning" className={footerLinkClass}>
                Learning hub
              </Link>
            </li>
            <li>
              <Link to="/interviews" className={footerLinkClass}>
                Interview preparation
              </Link>
            </li>
          </FooterColumn>

          <FooterColumn title="Resources">
            <li>
              <a href="#pricing" className={footerLinkClass}>
                Premium
              </a>
            </li>
            <li>
              <a href="#how" className={footerLinkClass}>
                How it works
              </a>
            </li>
          </FooterColumn>

          <FooterColumn title="Feature guides">
            <li><Link to="/features/resume-analysis" className={footerLinkClass}>Resume analysis</Link></li>
            <li><Link to="/features/job-discovery" className={footerLinkClass}>Job discovery</Link></li>
            <li><Link to="/features/skill-gap-analysis" className={footerLinkClass}>Skill gap analysis</Link></li>
            <li><Link to="/features/learning-roadmaps" className={footerLinkClass}>Learning roadmaps</Link></li>
            <li><Link to="/features/application-tracking" className={footerLinkClass}>Application tracking</Link></li>
            <li><Link to="/features/interview-preparation" className={footerLinkClass}>Interview preparation</Link></li>
          </FooterColumn>
        </div>

        <div className="mt-10 border-t pt-5 sm:mt-12 sm:pb-2">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} CareerOS. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
