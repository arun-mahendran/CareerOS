import {
  BarChart3,
  BriefcaseBusiness,
  ChevronRight,
  Code2,
  Flag,
  Map,
  Send,
  TrendingUp,
} from "lucide-react";

const STEPS = [
  { label: "Learn", icon: BarChart3 },
  { label: "Build", icon: Code2 },
  { label: "Apply", icon: Send },
  { label: "Grow", icon: Flag },
];

export function AuthJourney() {
  return (
    <section className="auth-journey" aria-label="Your career journey">
      <h1>
        Welcome back to
        <br />
        your <span className="auth-title-accent">career journey.</span>
      </h1>
      <p className="auth-intro">Your next opportunity is closer than you think.</p>
      <div className="journey-art" aria-hidden="true">
        <div className="journey-readiness journey-tile">
          <div className="journey-readiness-content">
            <span className="journey-icon">
              <BarChart3 />
            </span>
            <div className="journey-readiness-copy">
              <p>Career readiness</p>
              <strong>82%</strong>
            </div>
            <span className="journey-growth">
              <TrendingUp /> +12%
            </span>
          </div>
          <div className="journey-meter">
            <span />
          </div>
        </div>

        <ol className="journey-steps">
          {STEPS.map(({ label, icon: Icon }, index) => (
            <li key={label} className={index === STEPS.length - 1 ? "is-current" : undefined}>
              <span className="journey-step-icon">
                <Icon />
              </span>
              <span>{label}</span>
            </li>
          ))}
        </ol>

        <div className="journey-cards">
          <div className="journey-matches journey-tile">
            <span className="journey-icon">
              <BriefcaseBusiness />
            </span>
            <div>
              <strong>3 new role matches</strong>
              <p>Based on your profile</p>
            </div>
            <ChevronRight className="journey-card-chevron" />
          </div>
          <div className="journey-roadmap journey-tile">
            <span className="journey-icon">
              <Map />
            </span>
            <div className="journey-roadmap-copy">
              <strong>Your roadmap</strong>
              <p>4 of 7 steps completed</p>
              <div className="journey-segments">
                {Array.from({ length: 7 }, (_, i) => (
                  <span key={i} className={i < 4 ? "is-complete" : undefined} />
                ))}
              </div>
            </div>
            <ChevronRight className="journey-card-chevron" />
          </div>
        </div>
      </div>
    </section>
  );
}
