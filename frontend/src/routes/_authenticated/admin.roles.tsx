import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Check, ChevronDown, ListChecks, Sparkles, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { AdminPage, Empty, Panel, StatCard, Table, btn } from "@/components/admin/ui";
import { BackendRequired } from "@/components/admin/backend-required";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { admin, USE_API, type AdminRole } from "@/services/backend";
import { levelName, targetLevelFromPercentage } from "@/lib/skills/model";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/roles")({
  head: () => ({ meta: [{ title: "Roles & skills — CareerOS Admin" }, { name: "description", content: "Manage career roles and their skill requirements." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Roles & skills — CareerOS Admin" }, { property: "og:description", content: "Manage career roles and their skill requirements." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: Roles,
});

function Roles() {
  const catalog = useQuery({
    queryKey: ["admin", "role-catalog"],
    enabled: USE_API,
    queryFn: admin.roleCatalog,
  });
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const roles = catalog.data?.roles ?? [];
  const selected = roles.find((role) => role.name === selectedName) ?? roles[0] ?? null;

  if (!USE_API) return <BackendRequired title="Roles & Skills" titleClassName="font-bold" sub="Manage career roles and their skill requirements." crumbs={[{ label: "Roles & Skills" }]} />;

  return (
    <AdminPage title="Roles & Skills" titleClassName="font-bold" crumbs={[{ label: "Roles & Skills" }]} sub="Manage career roles and their skill requirements." live>
      {catalog.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-24 animate-pulse rounded-xl border bg-muted/40" />)}
        </div>
      ) : catalog.isError || !catalog.data ? (
        <Panel title="Could not load role requirements">
          <div className="p-5"><button className={btn} onClick={() => void catalog.refetch()}>Try again</button></div>
        </Panel>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total roles" value={catalog.data.total_roles} icon={Target} />
            <StatCard label="Unique skills" value={catalog.data.unique_skills} icon={Sparkles} />
            <StatCard label="Required skill mappings" value={catalog.data.required_mappings} icon={ListChecks} />
            <StatCard label="Preferred skill mappings" value={catalog.data.preferred_mappings} icon={BookOpen} />
          </div>

          {catalog.data.missing_catalog_skills.length > 0 && (
            <p role="status" className="mt-4 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
              These configured skills are missing from the canonical skill catalog: {catalog.data.missing_catalog_skills.join(", ")}.
            </p>
          )}

          <div className="mt-5">
            <RoleRequirementsPanel
              roles={roles}
              selectedRole={selected}
              onRoleSelect={(role) => setSelectedName(role.name)}
            />
          </div>
        </>
      )}
    </AdminPage>
  );
}

type SkillFilter = "all" | "required" | "preferred";

export function RoleRequirementsPanel({
  roles,
  selectedRole,
  onRoleSelect,
}: {
  roles: AdminRole[];
  selectedRole: AdminRole | null;
  onRoleSelect: (role: AdminRole) => void;
}) {
  const [rolePickerOpen, setRolePickerOpen] = useState(false);
  const [roleSearch, setRoleSearch] = useState("");
  const [filter, setFilter] = useState<SkillFilter>("all");
  const requirements = selectedRole?.requirements ?? [];
  const requiredCount = requirements.filter((item) => item.importance === "REQUIRED").length;
  const preferredCount = requirements.filter((item) => item.importance === "PREFERRED").length;
  const visibleSkills = useMemo(() => requirements
    .filter((item) => filter === "all" || item.importance.toLowerCase() === filter)
    .sort((a, b) => {
      const importance = (a.importance === "REQUIRED" ? 0 : 1) - (b.importance === "REQUIRED" ? 0 : 1);
      return importance || a.skill.localeCompare(b.skill, "en", { sensitivity: "base" });
    }), [filter, requirements]);

  return (
    <Panel title="Role skill requirements">
      {!selectedRole ? <Empty text="No supported career roles are available." /> : (
        <div className="space-y-4 p-4 sm:p-5">
          <div className="max-w-full sm:max-w-xl">
            <label id="career-role-label" className="mb-1.5 block text-xs font-medium text-muted-foreground">Select career role</label>
            <Popover open={rolePickerOpen} onOpenChange={(open) => {
              setRolePickerOpen(open);
              if (!open) setRoleSearch("");
            }}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  role="combobox"
                  aria-labelledby="career-role-label"
                  aria-expanded={rolePickerOpen}
                  aria-controls="career-role-options"
                  className="flex h-10 w-full items-center justify-between gap-3 rounded-lg border bg-background px-3 text-left text-sm shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 truncate font-medium">{selectedRole.name}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {selectedRole.requirements.length} skills
                    <ChevronDown aria-hidden="true" className="size-4" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-0" sideOffset={4}>
                <Command>
                  <CommandInput aria-label="Search career roles" placeholder="Search career roles…" value={roleSearch} onValueChange={setRoleSearch} />
                  <CommandList id="career-role-options" className="max-h-[min(50vh,320px)]">
                    <CommandEmpty>No career roles match your search.</CommandEmpty>
                    {roles.map((role) => (
                      <CommandItem
                        key={role.name}
                        value={role.name}
                        onSelect={() => {
                          onRoleSelect(role);
                          setRolePickerOpen(false);
                          setRoleSearch("");
                        }}
                        className={cn(
                          "min-h-10 cursor-pointer justify-between gap-3",
                          selectedRole.name === role.name && "bg-primary/5",
                        )}
                      >
                        <span className="truncate">{role.name}</span>
                        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                          {role.requirements.length} skills
                          {selectedRole.name === role.name && <Check aria-hidden="true" className="size-4 text-primary" />}
                        </span>
                      </CommandItem>
                    ))}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
          </div>

          <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
            <p aria-live="polite" className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{requirements.length} configured skills</span>
              <span className="mx-1.5" aria-hidden="true">·</span>{requiredCount} required
              <span className="mx-1.5" aria-hidden="true">·</span>{preferredCount} preferred
            </p>
            <div role="group" aria-label="Filter skills" className="flex w-full gap-1 rounded-lg bg-muted/70 p-1 sm:w-auto">
              <SkillFilterButton active={filter === "all"} onClick={() => setFilter("all")}>All skills ({requirements.length})</SkillFilterButton>
              <SkillFilterButton active={filter === "required"} onClick={() => setFilter("required")}>Required ({requiredCount})</SkillFilterButton>
              <SkillFilterButton active={filter === "preferred"} onClick={() => setFilter("preferred")}>Preferred ({preferredCount})</SkillFilterButton>
            </div>
          </div>

          {visibleSkills.length === 0 ? <Empty text="No skills are configured for this filter." /> : (
            <Table
              head={["Skill", "Category", "Requirement", "Target proficiency"]}
              compact
              tableClassName="table-fixed min-w-[620px] sm:min-w-0"
              columnWidths={["28%", "26%", "23%", "23%"]}
            >
              {visibleSkills.map((item) => (
                <tr key={item.skill} className="transition-colors hover:bg-surface">
                  <td className="whitespace-normal break-words px-2.5 py-2.5 font-medium">{item.skill}</td>
                  <td className="whitespace-normal break-words px-2.5 py-2.5 text-muted-foreground">{item.category}</td>
                  <td className="px-2.5 py-2.5">
                    <span className={cn(
                      "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      item.importance === "REQUIRED"
                        ? "border-primary/20 bg-primary/10 text-primary"
                        : "border-border bg-muted text-muted-foreground",
                    )}>{item.importance === "REQUIRED" ? "Required" : "Preferred"}</span>
                  </td>
                  <td className="px-2.5 py-2.5">
                    <span className="font-medium">{levelName(targetLevelFromPercentage(item.level))}</span>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      )}
    </Panel>
  );
}

function SkillFilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "min-h-9 flex-1 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none",
        active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >{children}</button>
  );
}
