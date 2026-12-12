import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminPage, Panel, btnPrimary } from "@/components/admin/ui";
import { platformMaintenance, USE_API, type MaintenanceSettings } from "@/services/backend";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({ meta: [{ title: "Settings — CareerOS Admin" }, { name: "description", content: "Platform configuration." }, { name: "robots", content: "noindex" }, { property: "og:title", content: "Settings — CareerOS Admin" }, { property: "og:description", content: "Platform configuration." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: SettingsPage,
});

const SECTIONS = {
  platform: { label: "Platform", fields: [["Platform name", "CareerOS"]], toggles: ["Allow new candidate sign-ups"] },
  email: { label: "Email", fields: [["Sender name", "CareerOS"], ["Sender address", "alerts@careeros.app"]], toggles: ["Send daily digest"] },
  google: { label: "Google", fields: [["OAuth client ID", ""]], toggles: ["Google sign-in", "Google Calendar sync"] },
  payments: { label: "Payments", fields: [["Currency", "INR"]], toggles: ["Enable Premium plan"] },
  notifications: { label: "Notifications", fields: [["Max emails per user / day", "5"]], toggles: ["New company job alerts", "Interview reminders", "Roadmap reminders"] },
} as const;

type MaintenanceDraft = { enabled: boolean; message: string; estimated_return_at: string; support_email: string };

function toDraft(settings: MaintenanceSettings): MaintenanceDraft {
  const date = settings.estimated_return_at ? new Date(settings.estimated_return_at) : null;
  return {
    enabled: settings.enabled,
    message: settings.message ?? "",
    estimated_return_at: date && !Number.isNaN(date.getTime())
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      : "",
    support_email: settings.support_email ?? "",
  };
}

function SettingsPage() {
  const queryClient = useQueryClient();
  const [on, setOn] = useState<Record<string, boolean>>({ "Allow new candidate sign-ups": true, "Google sign-in": true, "New company job alerts": true, "Interview reminders": true });
  const maintenance = useQuery({ queryKey: ["admin", "maintenance-settings"], queryFn: platformMaintenance.get, enabled: USE_API });
  const [draft, setDraft] = useState<MaintenanceDraft>({ enabled: false, message: "", estimated_return_at: "", support_email: "" });
  useEffect(() => {
    if (maintenance.data) setDraft(toDraft(maintenance.data));
  }, [maintenance.data]);
  const saveMaintenance = useMutation({
    mutationFn: () => platformMaintenance.update({
      enabled: draft.enabled,
      message: draft.message.trim() || null,
      estimated_return_at: draft.estimated_return_at ? new Date(draft.estimated_return_at).toISOString() : null,
      support_email: draft.support_email.trim() || null,
    }),
    onSuccess: (saved) => {
      setDraft(toDraft(saved));
      queryClient.setQueryData(["admin", "maintenance-settings"], saved);
      queryClient.setQueryData(["system", "maintenance"], saved);
      toast.success(saved.enabled ? "Maintenance mode enabled" : "Maintenance settings saved");
    },
    onError: (error) => toast.error((error as Error).message || "Couldn't save maintenance settings."),
  });
  return (
    <AdminPage title="Settings" crumbs={[{ label: "Settings" }]} sub="Essential platform configuration. Secret keys are stored on the server, never here.">
      <Tabs defaultValue="platform">
        <TabsList>{Object.entries(SECTIONS).map(([k, s]) => <TabsTrigger key={k} value={k}>{s.label}</TabsTrigger>)}</TabsList>
        {Object.entries(SECTIONS).map(([k, s]) => (
          <TabsContent key={k} value={k} className="mt-4">
            <Panel title={`${s.label} settings`} right={<button className={btnPrimary} onClick={() => toast.success(`${s.label} settings saved`)}>Save</button>}>
              <div className="divide-y">
                {s.fields.map(([l, v]) => (
                  <label key={l} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
                    <span>{l}</span>
                    <input defaultValue={v} placeholder="Not configured" className="w-72 rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                  </label>
                ))}
                {s.toggles.map((t) => (
                  <div key={t} className="flex items-center justify-between px-5 py-4 text-sm">
                    <span>{t}</span>
                    <Switch aria-label={t} checked={!!on[t]} onCheckedChange={(v) => setOn({ ...on, [t]: v })} />
                  </div>
                ))}
              </div>
            </Panel>
            {k === "platform" && (
              <Panel title="Maintenance mode" sub="Temporarily pause regular user access while you carry out maintenance." className="mt-4">
                {!USE_API ? (
                  <p className="p-5 text-sm text-muted-foreground">Connect the CareerOS FastAPI backend to configure maintenance mode.</p>
                ) : maintenance.isPending ? (
                  <p className="p-5 text-sm text-muted-foreground" role="status">Loading maintenance settings…</p>
                ) : maintenance.isError ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-destructive" role="alert">
                    <span>Couldn't load maintenance settings.</span>
                    <button type="button" className={btnPrimary} onClick={() => void maintenance.refetch()}>Retry</button>
                  </div>
                ) : (
                  <form className="divide-y" onSubmit={(event) => { event.preventDefault(); saveMaintenance.mutate(); }}>
                    <div className="flex items-center justify-between gap-4 px-5 py-4 text-sm">
                      <div>
                        <p className="font-medium">Enable Maintenance Mode</p>
                        <p className="mt-1 text-xs text-muted-foreground">Regular users will see the maintenance page. Admin access remains available.</p>
                      </div>
                      <Switch aria-label="Maintenance mode" checked={draft.enabled} onCheckedChange={(enabled) => setDraft({ ...draft, enabled })} />
                    </div>
                    <label className="grid gap-2 px-5 py-4 text-sm">
                      <span className="font-medium">Maintenance message <span className="font-normal text-muted-foreground">(optional)</span></span>
                      <textarea maxLength={280} rows={3} value={draft.message} onChange={(event) => setDraft({ ...draft, message: event.target.value })} placeholder="Tell users what’s happening." className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                      <span className="text-xs text-muted-foreground">Up to 280 characters.</span>
                    </label>
                    <label className="grid gap-2 px-5 py-4 text-sm">
                      <span className="font-medium">Estimated return time <span className="font-normal text-muted-foreground">(optional)</span></span>
                      <input type="datetime-local" value={draft.estimated_return_at} onChange={(event) => setDraft({ ...draft, estimated_return_at: event.target.value })} className="w-full max-w-sm rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                      <span className="text-xs text-muted-foreground">Leave blank if there is no confirmed estimate.</span>
                    </label>
                    <label className="grid gap-2 px-5 py-4 text-sm">
                      <span className="font-medium">Support email <span className="font-normal text-muted-foreground">(optional)</span></span>
                      <input type="email" value={draft.support_email} onChange={(event) => setDraft({ ...draft, support_email: event.target.value })} placeholder="support@example.com" className="w-full max-w-sm rounded-lg border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                    </label>
                    {saveMaintenance.isError && <p className="px-5 py-3 text-sm text-destructive" role="alert">Couldn't save maintenance settings. {saveMaintenance.error.message}</p>}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <span className="text-xs text-muted-foreground" role="status">
                        {maintenance.data?.enabled ? "Maintenance is active for regular users." : "Maintenance is currently off."}
                      </span>
                      <button type="submit" className={btnPrimary} disabled={saveMaintenance.isPending}>
                        {saveMaintenance.isPending ? "Saving…" : "Save maintenance settings"}
                      </button>
                    </div>
                  </form>
                )}
              </Panel>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </AdminPage>
  );
}
