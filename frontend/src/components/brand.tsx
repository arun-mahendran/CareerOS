import { Link } from "@tanstack/react-router";
import { useState } from "react";
import careerosLogo from "@/assets/careeros-logo.png";
import { LIFECYCLE } from "@/lib/data";
import { cn } from "@/lib/utils";

export function Logo({ to = "/" }: { to?: "/" | "/dashboard" | "/admin" | null }) {
  const className =
    "careeros-logo relative block aspect-[4.15] w-32 overflow-hidden rounded-md dark:bg-white";
  // Frame the wordmark without the transparent margins in the supplied artwork.
  const image = (
    <img
      src={careerosLogo}
      alt="CareerOS"
      className="absolute top-1/2 left-1/2 w-[136%] max-w-none -translate-x-1/2 -translate-y-[51%] dark:w-[128%]"
    />
  );
  if (to === null) return <span className={className}>{image}</span>;
  return (
    <Link to={to} className={className}>
      {image}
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
        <circle cx={size / 2} cy={size / 2} r={r} className="stroke-muted" strokeWidth="3" fill="none" />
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
