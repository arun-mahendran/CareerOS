import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Crown, Target } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { AdminPagination } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { activitiesForSkill } from "@/lib/skills/model";
import { ApiError } from "@/services/api";
import {
  companyDirectory,
  type CompanyCompatibility,
  type CompatibilityOpportunity,
  type CompatibilitySkill,
} from "@/services/backend";

const PAGE_SIZE = 5;

function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail: string;
}) {
  return (
    <div className="rounded-xl border bg-background p-3.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function SkillNames({ skills, empty }: { skills: CompatibilitySkill[]; empty: string }) {
  if (!skills.length) return <p className="mt-2 text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {skills.map((skill) => (
        <span
          key={`${skill.skill}-${skill.category}`}
          className="rounded-md border bg-background px-2 py-1 text-xs"
        >
          {skill.skill}
          {skill.candidate_level_label !== "Not assessed" ? (
            <span className="ml-1 text-muted-foreground">· {skill.candidate_level_label}</span>
          ) : null}
        </span>
      ))}
    </div>
  );
}

function SkillList({
  title,
  skills,
  empty,
  action,
  role,
}: {
  title: string;
  skills: CompatibilitySkill[];
  empty: string;
  action: "learn" | "assess";
  role?: string | null;
}) {
  return (
    <section className="min-w-0 rounded-xl border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold">
          {title}{" "}
          <span className="text-xs font-normal text-muted-foreground">({skills.length})</span>
        </h4>
      </div>
      {!skills.length ? (
        <p className="mt-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y">
          {skills.map((skill) => {
            const activities = activitiesForSkill(skill.skill, role ?? "");
            return (
              <li
                key={`${skill.skill}-${skill.category}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{skill.skill}</p>
                  <p className="text-xs text-muted-foreground">
                    {skill.category} · {skill.jobs_requesting} relevant{" "}
                    {skill.jobs_requesting === 1 ? "job" : "jobs"}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{skill.explanation}</p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-xs font-medium">
                  {action === "learn" && (
                    <Link
                      to="/learning"
                      search={{ skill: skill.skill }}
                      className="text-primary hover:underline"
                    >
                      Find resources
                    </Link>
                  )}
                  {action === "learn" && activities.length > 0 && (
                    <Link to="/roadmap" className="text-primary hover:underline">
                      Roadmap ({activities.length})
                    </Link>
                  )}
                  {action === "assess" && (
                    <Link to="/skills" className="text-primary hover:underline">
                      Assess skills
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Opportunity({ item }: { item: CompatibilityOpportunity }) {
  return (
    <article className="rounded-xl border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-semibold">{item.title}</h4>
          <p className="mt-1 text-xs text-muted-foreground">
            {[item.location, item.work_arrangement, item.experience_level]
              .filter(Boolean)
              .join(" · ") || "Location and arrangement unavailable"}
          </p>
        </div>
        <span
          className={`rounded-full border px-2 py-1 text-[11px] font-medium ${item.ranking_confidence === "SUFFICIENT" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}
        >
          {item.ranking_confidence === "SUFFICIENT" ? "Data sufficient" : "Limited data"}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric
          label="Matched"
          value={item.matched_skills.length}
          detail="Present in your profile"
        />
        <Metric label="Missing" value={item.missing_skills.length} detail="Rated unfamiliar" />
        <Metric
          label="Not assessed"
          value={item.not_assessed_skills.length}
          detail="No rating saved"
        />
        <Metric
          label="Assessment coverage"
          value={`${item.assessment_coverage_percent}%`}
          detail={`${item.assessed_count} of ${item.requirement_count} requirements rated`}
        />
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div>
          <p className="text-xs font-semibold">Matched skills</p>
          <SkillNames skills={item.matched_skills} empty="No assessed skill is present." />
        </div>
        <div>
          <p className="text-xs font-semibold">Missing skills</p>
          <SkillNames skills={item.missing_skills} empty="No skills are marked unfamiliar." />
        </div>
        <div>
          <p className="text-xs font-semibold">Not assessed</p>
          <SkillNames
            skills={item.not_assessed_skills}
            empty="All listed skills have an assessment."
          />
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{item.match_explanation}</p>
      <p className="mt-1 text-xs text-muted-foreground">{item.experience_caveat}</p>
      <div className="mt-3 flex flex-wrap gap-4 text-sm font-medium">
        <Link
          to="/jobs/$jobId"
          params={{ jobId: item.job_id }}
          className="text-primary hover:underline"
        >
          View job
        </Link>
        <Link to="/skills" search={{ job: item.job_id }} className="text-primary hover:underline">
          Analyze skill gaps
        </Link>
      </div>
    </article>
  );
}

function Results({
  data,
  page,
  onPageChange,
  companyId,
}: {
  data: CompanyCompatibility;
  page: number;
  onPageChange: (page: number) => void;
  companyId: string;
}) {
  if (data.status === "NO_TARGET_ROLE")
    return (
      <div className="rounded-xl border p-6 text-center">
        <Target className="mx-auto size-6 text-primary" />
        <h3 className="mt-2 font-semibold">Choose a target role</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Set your career target in Profile to find relevant company opportunities.
        </p>
        <Link
          to="/profile"
          className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
        >
          Update profile
        </Link>
      </div>
    );
  if (data.status === "UNSUPPORTED_ROLE")
    return (
      <div className="rounded-xl border p-6 text-center">
        <h3 className="font-semibold">This target role is not supported yet</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose one of CareerOS's configured career roles to view role-aligned opportunities.
        </p>
        <Link
          to="/profile"
          className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
        >
          Update target role
        </Link>
      </div>
    );
  if (data.status === "NO_RELEVANT_OPPORTUNITIES")
    return (
      <div className="rounded-xl border bg-background p-7 text-center">
        <h3 className="font-semibold">No matching opportunities yet</h3>
        <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
          This company currently has no identified opportunities aligned with your target role.
        </p>
        <Link
          to="/companies/$companyId"
          params={{ companyId }}
          search={{ tab: "positions" }}
          className="mt-4 inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Explore open positions
        </Link>
      </div>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">Target role</p>
          <h3 className="text-lg font-semibold">{data.target_role}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Unique skills are counted once across {data.relevant_opportunities} role-aligned
            opportunities.
          </p>
        </div>
        <Link to="/skills" className="text-sm font-medium text-primary hover:underline">
          Review skill assessments
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Matched skills"
          value={data.matched_skills.length}
          detail="Rated above Unfamiliar"
        />
        <Metric
          label="Missing skills"
          value={data.missing_skills.length}
          detail="Explicitly rated Unfamiliar"
        />
        <Metric
          label="Not assessed"
          value={data.not_assessed_skills.length}
          detail="No saved rating"
        />
        <Metric
          label="Assessment coverage"
          value={`${data.assessment_coverage_percent}%`}
          detail={`${data.assessed_skill_count} of ${data.skill_count} unique skills assessed`}
        />
      </div>
      <p className="rounded-lg bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
        “Matched” means the skill is present in your assessed profile. It does not guarantee you
        meet an employer's proficiency target; an unspecified target remains unspecified. This is a
        planning aid, not a hiring probability or employer ATS score.
      </p>
      <div className="grid gap-3 lg:grid-cols-3">
        <SkillList
          title="Priority skills to develop"
          skills={data.priority_missing_skills}
          empty="No relevant skills are currently marked unfamiliar."
          action="learn"
          role={data.target_role}
        />
        <div className="rounded-xl border bg-background p-4 lg:col-span-2">
          <SkillList
            title="Skills to assess"
            skills={data.priority_not_assessed_skills}
            empty="All skills in these opportunities have a saved assessment."
            action="assess"
            role={data.target_role}
          />
        </div>
      </div>
      <section className="space-y-3">
        <div>
          <h3 className="font-semibold">Best matching opportunities</h3>
          <p className="text-xs text-muted-foreground">
            Ranked by data sufficiency, assessed skill presence, and assessment coverage.
          </p>
        </div>
        {!data.opportunities.length ? (
          <p className="rounded-xl border p-5 text-sm text-muted-foreground">
            No opportunities on this page.
          </p>
        ) : (
          data.opportunities.map((item) => <Opportunity key={item.job_id} item={item} />)
        )}
        {data.total > PAGE_SIZE && (
          <AdminPagination
            total={data.total}
            page={page - 1}
            pageSize={PAGE_SIZE}
            itemLabel="opportunities"
            onPageChange={(next) => onPageChange(next + 1)}
            hideNavigationWhenSinglePage
          />
        )}
      </section>
    </div>
  );
}

export function CompanyCompatibilitySection({
  companyId,
  userId,
}: {
  companyId: string;
  userId: string;
}) {
  const [pages, setPages] = useState<Record<string, number>>({});
  const page = pages[companyId] ?? 1;
  const query = useQuery({
    queryKey: ["companies", companyId, "compatibility", userId, page],
    queryFn: () => companyDirectory.compatibility(companyId, page, PAGE_SIZE),
    enabled: !!companyId && !!userId,
    staleTime: 0,
    gcTime: 0,
  });
  useEffect(() => {
    if (query.data?.status !== "READY") return;
    const lastPage = Math.max(1, Math.ceil(query.data.total / PAGE_SIZE));
    if (page > lastPage) setPages((current) => ({ ...current, [companyId]: lastPage }));
  }, [companyId, page, query.data]);
  const locked = query.error instanceof ApiError && query.error.status === 402;
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">My Compatibility</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Compare your assessed skills with active opportunities aligned to your target role.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-200">
          <Crown className="size-3.5" /> Premium
        </span>
      </div>
      {locked ? (
        <div className="rounded-xl border bg-background p-6 text-center">
          <Crown className="mx-auto size-7 text-amber-600 dark:text-amber-300" />
          <h3 className="mt-2 font-semibold">Personalized company compatibility</h3>
          <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
            See role-aligned opportunities, skills you have assessed, skills to develop, and
            learning paths connected to your profile.
          </p>
          <Button asChild className="mt-4">
            <Link to="/premium">Upgrade to Premium</Link>
          </Button>
        </div>
      ) : query.isPending ? (
        <div className="space-y-3">
          <Skeleton className="h-24 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : query.isError ? (
        <div className="rounded-xl border p-5 text-sm text-destructive">
          My Compatibility is unavailable.{" "}
          <button type="button" onClick={() => query.refetch()} className="ml-1 underline">
            Try again
          </button>
        </div>
      ) : query.data ? (
        <Results
          data={query.data}
          page={page}
          onPageChange={(next) => setPages((current) => ({ ...current, [companyId]: next }))}
          companyId={companyId}
        />
      ) : null}
      {query.data?.status !== "NO_RELEVANT_OPPORTUNITIES" && (
        <p className="flex items-start gap-2 border-t pt-3 text-[11px] text-muted-foreground">
          <BookOpen className="mt-0.5 size-3.5 shrink-0" /> Assessment coverage is based on the
          unique persisted requirements in the relevant job set. Jobs with limited listing or
          assessment data are ranked after data-sufficient matches.
        </p>
      )}
    </section>
  );
}
