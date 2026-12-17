import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AdminPage, Empty, Panel, StatCard } from "@/components/admin/ui";
import { ACTIVITIES, ROLE_ROADMAPS, TARGET_ROLE_NAMES, type Phase, type RoleRoadmap } from "@/lib/roadmap/catalog";
import { BookOpen, Check, ChevronDown, Layers3, Map } from "lucide-react";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/roadmaps")({
  head: () => ({ meta: [{ title: "Roadmaps — CareerOS Admin" }, { name: "description", content: "Explore role-based learning paths available to candidates." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Roadmaps — CareerOS Admin" }, { property: "og:description", content: "Explore role-based learning paths available to candidates." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Roadmaps,
});

const topicIds = (roadmaps: RoleRoadmap[]) => new Set(
  roadmaps.flatMap((roadmap) => roadmap.phases.flatMap((phase) => phase.activities.filter((id) => !!ACTIVITIES[id]))),
);

export const ROADMAP_CATALOG_SUMMARY = {
  roadmaps: ROLE_ROADMAPS.length,
  phases: ROLE_ROADMAPS.reduce((total, roadmap) => total + roadmap.phases.length, 0),
  topics: topicIds(ROLE_ROADMAPS).size,
};

export function roadmapForSupportedRole(role: string): RoleRoadmap | null {
  if (role === "Backend Engineer") {
    return ROLE_ROADMAPS.find((roadmap) => roadmap.role === "Backend Developer") ?? null;
  }
  return ROLE_ROADMAPS.find((roadmap) => roadmap.role === role) ?? null;
}

function Roadmaps() {
  return (
    <AdminPage title="Roadmaps" titleClassName="font-bold" crumbs={[{ label: "Roadmaps" }]} sub="Explore role-based learning paths available to candidates." live>
      <RoadmapAdminContent />
    </AdminPage>
  );
}

export function RoadmapAdminContent() {
  const [selectedRole, setSelectedRole] = useState(TARGET_ROLE_NAMES[0] ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [roleSearch, setRoleSearch] = useState("");
  const roadmap = roadmapForSupportedRole(selectedRole);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Total roadmaps" value={ROADMAP_CATALOG_SUMMARY.roadmaps} icon={Map} />
        <StatCard label="Learning phases" value={ROADMAP_CATALOG_SUMMARY.phases} icon={Layers3} />
        <StatCard label="Learning topics" value={ROADMAP_CATALOG_SUMMARY.topics} icon={BookOpen} />
      </div>

      <div className="mt-5">
        <Panel title="Career roadmap">
          <div className="space-y-4 p-4 sm:p-5">
            <div className="max-w-full sm:max-w-xl">
              <label id="career-roadmap-role-label" className="mb-1.5 block text-xs font-medium text-muted-foreground">Select career role</label>
              <Popover open={pickerOpen} onOpenChange={(open) => {
                setPickerOpen(open);
                if (!open) setRoleSearch("");
              }}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    role="combobox"
                    aria-labelledby="career-roadmap-role-label"
                    aria-expanded={pickerOpen}
                    aria-controls="career-roadmap-role-options"
                    className="flex h-10 w-full items-center justify-between gap-3 rounded-lg border bg-background px-3 text-left text-sm shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 truncate font-medium">{selectedRole || "Choose a career role"}</span>
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0" sideOffset={4}>
                  <Command>
                    <CommandInput aria-label="Search career roles" placeholder="Search career roles…" value={roleSearch} onValueChange={setRoleSearch} />
                    <CommandList id="career-roadmap-role-options" className="max-h-[min(50vh,320px)]">
                      <CommandEmpty>No career roles match your search.</CommandEmpty>
                      {TARGET_ROLE_NAMES.map((role) => (
                        <CommandItem
                          key={role}
                          value={role}
                          onSelect={() => {
                            setSelectedRole(role);
                            setPickerOpen(false);
                            setRoleSearch("");
                          }}
                          className={cn("min-h-10 cursor-pointer justify-between gap-3", role === selectedRole && "bg-primary/5")}
                        >
                          <span className="truncate">{role}</span>
                          {role === selectedRole && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
                        </CommandItem>
                      ))}
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            {!roadmap ? <Empty text="No roadmap configured for this role." /> : (
              <RoadmapDetails key={selectedRole} role={selectedRole} roadmap={roadmap} />
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}

function RoadmapDetails({ role, roadmap }: { role: string; roadmap: RoleRoadmap }) {
  const learningTopics = topicIds([roadmap]).size;
  return (
    <div>
      <p aria-live="polite" className="mb-3 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{roadmap.phases.length} phases</span>
        <span className="mx-1.5" aria-hidden="true">·</span>{learningTopics} learning topics
      </p>
      {role === "Backend Engineer" && (
        <p className="mb-3 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          Backend Engineer currently shares the Backend Developer learning path.
        </p>
      )}
      <Accordion key={role} type="single" collapsible className="divide-y rounded-lg border px-3 sm:px-4">
        {roadmap.phases.map((phase, index) => <RoadmapPhase key={phase.id} phase={phase} index={index} />)}
      </Accordion>
    </div>
  );
}

function RoadmapPhase({ phase, index }: { phase: Phase; index: number }) {
  const topics = phase.activities.flatMap((id) => ACTIVITIES[id] ? [ACTIVITIES[id]!] : []);
  return (
    <AccordionItem value={phase.id} className="border-b-0">
      <AccordionTrigger className="gap-3 py-3 text-left text-sm no-underline hover:no-underline">
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-semibold tabular-nums text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
          <span className="min-w-0 flex-1 truncate font-medium">{phase.title}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground">{topics.length} {topics.length === 1 ? "topic" : "topics"}</span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="pb-3 pl-10">
        <p className="text-sm leading-relaxed text-muted-foreground">{phase.description}</p>
        {topics.length > 0 ? (
          <ul className="mt-2 divide-y rounded-lg border bg-background">
            {topics.map((activity) => (
              <li key={activity.id} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="min-w-0 text-sm font-medium">{activity.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{activity.hours}h <span aria-hidden="true">·</span> {activity.difficulty}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted-foreground">No learning topics are configured for this phase.</p>}
      </AccordionContent>
    </AccordionItem>
  );
}
