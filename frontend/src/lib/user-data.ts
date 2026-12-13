import { queryOptions, useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { auth, db, getUserId } from "@/services/backend";

export { getUserId };

export type SavedJob = { id: string; job_id: string; status: string; created_at: string };

export const STATUSES = ["saved", "applied", "interviewing", "offer", "rejected"] as const;

export const savedJobsQuery = queryOptions({
  queryKey: ["saved_jobs"],
  queryFn: async () => {
    const { data, error } = await db.from("saved_jobs").select("id, job_id, status, created_at").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as SavedJob[];
  },
});

export const progressQuery = queryOptions({
  queryKey: ["roadmap_progress"],
  queryFn: async () => {
    const { data, error } = await db.from("roadmap_progress").select("step_id").eq("status", "completed");
    if (error) throw error;
    return ((data ?? []) as { step_id: string }[]).map((r) => r.step_id);
  },
});

export const profileQuery = queryOptions({
  queryKey: ["profile"],
  queryFn: async () => {
    const u = await auth.getUser();
    if (!u) return null;
    return {
      id: u.id,
      email: u.email,
      full_name: u.full_name,
      target_role: u.target_role ?? "Frontend Engineer",
      avatar_url: u.avatar_url,
      role: u.role,
    };
  },
});

type ProfilePatch = { full_name?: string | null; target_role: string };
const mutationKey = ["profile", "update"] as const;

export function useProfileUpdate(options: {
  onSuccess: (role: string) => void;
  onError: () => void;
}) {
  const client = useQueryClient();
  const isPending = useIsMutating({ mutationKey }) > 0;
  const { mutate } = useMutation({
    mutationKey,
    // Fail offline edits promptly so they cannot replay under a later session.
    networkMode: "always",
    retry: false,
    mutationFn: async ({ id, patch }: { id: string; patch: ProfilePatch }) => {
      const { data, error } = await db
        .from("profiles")
        .update(patch)
        .eq("id", id)
        .select("id, full_name, target_role")
        .single();
      if (error) throw error;
      if (
        data?.id !== id ||
        typeof data.target_role !== "string" ||
        !data.target_role.trim() ||
        (!("full_name" in patch) && data.target_role !== patch.target_role)
      ) {
        throw new Error("Profile update was not confirmed.");
      }
      const saved: ProfilePatch = { target_role: data.target_role };
      if ("full_name" in patch) {
        if (data.full_name !== null && typeof data.full_name !== "string") {
          throw new Error("Profile name was not confirmed.");
        }
        saved.full_name = data.full_name;
      }
      return saved;
    },
    onSuccess: (saved, { id }) => {
      if (client.getQueryData(profileQuery.queryKey)?.id !== id) return;
      // A profile read started before the write can finish after it.
      void client.cancelQueries({ queryKey: profileQuery.queryKey, exact: true });
      auth.syncProfile(id, saved);
      client.setQueryData(profileQuery.queryKey, (profile) =>
        profile?.id === id ? { ...profile, ...saved } : profile,
      );
      options.onSuccess(saved.target_role);
    },
    onError: options.onError,
  });

  function save(patch: ProfilePatch) {
    const profile = client.getQueryData(profileQuery.queryKey);
    // Check synchronously too: two selectors can submit before React renders disabled controls.
    if (!profile || client.isMutating({ mutationKey })) return;
    if (!("full_name" in patch) && profile.target_role === patch.target_role) return;
    mutate({ id: profile.id, patch });
  }

  return { save, isPending };
}
