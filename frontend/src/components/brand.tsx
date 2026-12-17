import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import careerosLogo from "@/assets/careeros-logo.png";
import { LIFECYCLE } from "@/lib/data";
import { cn } from "@/lib/utils";

export function Logo({ to = "/" }: { to?: "/" | "/dashboard" | "/admin" | null }) {
  const logoId = useId().replaceAll(":", "");
  const className = "careeros-logo relative block aspect-[4.15] w-32 overflow-hidden";
  // Frame the wordmark without the transparent margins in the supplied artwork.
  const image = (
    <>
      <img
        src={careerosLogo}
        alt="CareerOS"
        className="absolute top-1/2 left-1/2 w-[136%] max-w-none -translate-x-1/2 -translate-y-[51%] dark:w-[128%]"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 2132 738"
        className="absolute top-1/2 left-1/2 w-[136%] max-w-none -translate-x-1/2 -translate-y-[51%] opacity-0 dark:w-[128%] dark:opacity-100"
      >
        <defs>
          <filter
            id={`${logoId}-wordmark-light`}
            filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
            x="700"
            y="190"
            width="820"
            height="390"
          >
            <feColorMatrix values="0 0 0 0 0.973 0 0 0 0 0.980 0 0 0 0 0.988 0 0 0 1 0" />
          </filter>
          <filter
            id={`${logoId}-wordmark-indigo`}
            filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
            x="1490"
            y="190"
            width="370"
            height="390"
          >
            <feColorMatrix values="0 0 0 0 0.647 0 0 0 0 0.686 0 0 0 0 0.980 0 0 0 1 0" />
          </filter>
          <clipPath id={`${logoId}-career-clip`}>
            <rect x="700" y="190" width="820" height="390" />
          </clipPath>
          <clipPath id={`${logoId}-os-clip`}>
            <rect x="1490" y="190" width="370" height="390" />
          </clipPath>
        </defs>
        <image
          href={careerosLogo}
          width="2132"
          height="738"
          clipPath={`url(#${logoId}-career-clip)`}
          filter={`url(#${logoId}-wordmark-light)`}
        />
        <image
          href={careerosLogo}
          width="2132"
          height="738"
          clipPath={`url(#${logoId}-os-clip)`}
          filter={`url(#${logoId}-wordmark-indigo)`}
        />
      </svg>
    </>
  );
  if (to === null) return <span className={className}>{image}</span>;
  return (
    <Link to={to} className={className}>
      {image}
    </Link>
  );
}

/** Cropped mark from the original CareerOS wordmark artwork for compact navigation. */
export function LogoMark({ to = "/dashboard" }: { to?: "/dashboard" | "/admin" }) {
  return (
    <Link
      to={to}
      aria-label="CareerOS"
      className="relative block size-6 shrink-0 overflow-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img
        src={careerosLogo}
        alt=""
        aria-hidden="true"
        className="absolute left-[-22px] top-[-15px] max-w-none"
        width={152}
        height={53}
      />
    </Link>
  );
}

export function Lifecycle({ active = 0, compact = false }: { active?: number; compact?: boolean }) {
  return (
    <ol className={cn("flex flex-wrap items-center gap-y-2", compact ? "gap-x-1" : "gap-x-2")}>
      {LIFECYCLE.map((s, i) => (
        <li key={s} className="flex items-center gap-1.5">
          <span
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors",
              i < active && "text-foreground",
              i === active && "bg-accent text-accent-foreground",
              i > active && "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                i < active ? "bg-success" : i === active ? "bg-primary" : "bg-border",
              )}
            />
            {s}
          </span>
          {i < LIFECYCLE.length - 1 && <span className="text-border">/</span>}
        </li>
      ))}
    </ol>
  );
}

export function MatchRing({ value, size = 44 }: { value: number; size?: number }) {
  const r = (size - 6) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="stroke-muted"
          strokeWidth="3"
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="stroke-primary"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
        />
      </svg>
      <span className="absolute font-mono text-[11px] font-semibold">{value}</span>
    </div>
  );
}

export function CompanyMark({ name, logo }: { name: string; logo?: string }) {
  const [logoFailed, setLogoFailed] = useState(false);

  if (logo && !logoFailed) {
    return (
      <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border bg-background p-1">
        <img
          src={logo}
          alt={`${name} logo`}
          onError={() => setLogoFailed(true)}
          className="size-full object-contain"
        />
      </span>
    );
  }

  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-surface font-display text-sm font-bold">
      {name[0]}
    </span>
  );
}
