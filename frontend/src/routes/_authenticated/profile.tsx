import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useState } from "react";
import {
  Check,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react";
import { profileQuery, useProfileUpdate } from "@/lib/user-data";
import { subscriptionStatusQuery } from "@/lib/subscription";
import { PageHeader } from "@/components/app-shell";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PasswordRequirements } from "@/components/password-requirements";
import { getPasswordRequirements } from "@/lib/password-policy";
import { toast } from "sonner";
import { isMaintenanceRejection } from "@/services/api";
import { auth, USE_API } from "@/services/backend";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => ({
    meta: [
      { title: "Profile & Account — CareerOS" },
      { name: "description", content: "Manage your personal information and account preferences." },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  return (
    <Suspense>
      <ProfileContent />
    </Suspense>
  );
}

function ProfileContent() {
  const { data: profile } = useSuspenseQuery(profileQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const subscriptionQuery = useQuery({ ...subscriptionStatusQuery, enabled: USE_API });
  const name = profile?.full_name || profile?.email?.split("@")[0] || "";
  const initials = name.slice(0, 1).toUpperCase() || "?";
  const googleConnected = profile?.authentication_providers.includes("google") ?? false;
  const signInMethod =
    [
      ...(profile?.password_enabled ? ["Email and password"] : []),
      ...(googleConnected ? ["Google"] : []),
    ].join(" + ") || "Unavailable";

  const [fullName, setFullName] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [saved, setSaved] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordPending, setPasswordPending] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [googleReauthCode, setGoogleReauthCode] = useState("");
  const [googleReauthReady, setGoogleReauthReady] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => setFullName(profile?.full_name ?? ""), [profile?.full_name]);
  useEffect(() => setTargetRole(profile?.target_role ?? ""), [profile?.target_role]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reauthCode = params.get("googleReauthCode");
    const hostedReauth = params.get("googleReauth") === "1";
    const reauthError = params.get("googleReauthError");
    if (reauthCode) {
      setGoogleReauthCode(reauthCode);
      setDeleteDialogOpen(true);
    }
    if (hostedReauth) {
      const expectedUser = sessionStorage.getItem("careeros.account-delete-reauth-user");
      sessionStorage.removeItem("careeros.account-delete-reauth-user");
      void auth.getUser().then(async (reauthenticatedUser) => {
        if (
          expectedUser &&
          expectedUser === profile?.id &&
          expectedUser === reauthenticatedUser?.id
        ) {
          setGoogleReauthReady(true);
          setDeleteDialogOpen(true);
          return;
        }
        toast.error("Google reauthentication did not match the signed-in account.");
        if (reauthenticatedUser && reauthenticatedUser.id !== expectedUser) {
          queryClient.clear();
          await auth.clearAfterAccountDeletion();
          await navigate({ to: "/auth" });
        }
      });
    }
    if (reauthError) toast.error("Google reauthentication was not completed. Please try again.");
    if (reauthCode || hostedReauth || reauthError) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    }
  }, [navigate, profile?.id, queryClient]);

  const update = useProfileUpdate({
    onSuccess: () => {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      toast.success("Profile updated");
    },
    onError: (error) => {
      if (!isMaintenanceRejection(error)) toast.error("Could not save your profile. Try again.");
    },
  });

  function save() {
    const role = targetRole.trim();
    update.save({ full_name: fullName.trim() || null, ...(role ? { target_role: role } : {}) });
  }

  async function changePassword() {
    setPasswordError("");
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (!getPasswordRequirements(newPassword).valid) {
      setPasswordError("Your new password does not meet all requirements.");
      return;
    }
    setPasswordPending(true);
    try {
      await auth.changePassword(currentPassword, newPassword);
      setPasswordDialogOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success("Password changed. Other sessions have been signed out.");
    } catch (error) {
      setPasswordError(
        error instanceof Error ? error.message : "Password could not be changed. Please try again.",
      );
    } finally {
      setPasswordPending(false);
    }
  }

  async function startGoogleReauthentication() {
    setDeleteError("");
    try {
      const result = await auth.beginGoogleReauth(profile?.id ?? "");
      if (result?.authorization_url) window.location.assign(result.authorization_url);
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "Google reauthentication could not be started.",
      );
    }
  }

  async function deleteAccount() {
    setDeleteError("");
    if (deleteConfirmation !== "DELETE") {
      setDeleteError("Type DELETE exactly to confirm.");
      return;
    }
    setDeletePending(true);
    try {
      await auth.deleteAccount(
        "DELETE",
        profile?.password_enabled ? deletePassword : undefined,
        !profile?.password_enabled ? googleReauthCode || undefined : undefined,
      );
      const userId = profile?.id;
      queryClient.clear();
      if (userId) {
        localStorage.removeItem(`careeros.activity.${userId}`);
        localStorage.removeItem(`careeros.logout.${userId}`);
      }
      await auth.clearAfterAccountDeletion();
      toast.success("Your CareerOS account has been deleted.");
      await navigate({ to: "/" });
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Account deletion could not be completed. Please try again.",
      );
    } finally {
      setDeletePending(false);
    }
  }

  const plan = USE_API ? subscriptionQuery.data?.plan : undefined;
  const planLabel = plan === "PREMIUM" ? "Premium" : plan === "FREE" ? "Free" : "Unavailable";
  const planVariant = plan === "PREMIUM" ? "default" : plan === "FREE" ? "secondary" : "outline";
  const createdDate = profile?.created_at ? new Date(profile.created_at) : null;

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Profile & Account"
        sub="Manage your personal information and account preferences."
      />

      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <Card className="flex h-full flex-col shadow-soft">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <UserRound className="size-4 text-primary" /> Personal information
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-6">
            <div className="flex items-center gap-4">
              <Avatar className="size-16 border border-border">
                {profile?.avatar_url && (
                  <AvatarImage src={profile.avatar_url} alt={name || "Profile"} />
                )}
                <AvatarFallback className="bg-accent text-lg font-semibold text-accent-foreground">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate font-semibold">{name}</p>
                <p className="truncate text-sm text-muted-foreground">{profile?.email}</p>
              </div>
            </div>

            <div className="grid gap-6">
              <div className="grid gap-2">
                <Label htmlFor="full-name">Full name</Label>
                <Input
                  id="full-name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Your name"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="target-role">Target role</Label>
                <Input
                  id="target-role"
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.target.value)}
                  placeholder="Frontend Engineer"
                />
              </div>
            </div>
            <div className="mt-auto pt-1">
              <Button onClick={save} disabled={!profile || update.isPending} className="min-w-28">
                {saved ? (
                  <>
                    <Check className="size-4" /> Saved
                  </>
                ) : (
                  "Save changes"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex h-full flex-col gap-4">
          <Card className="flex flex-1 flex-col shadow-soft">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard className="size-4 text-primary" /> Account
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-muted-foreground">Current plan</span>
                {plan === "PREMIUM" ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300/70 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300">
                    <Sparkles className="size-2.5" aria-hidden="true" />
                    Premium
                  </span>
                ) : (
                  <Badge variant={planVariant}>{planLabel}</Badge>
                )}
              </div>
              <InfoRow
                label="Member since"
                value={
                  createdDate && !Number.isNaN(createdDate.valueOf())
                    ? createdDate.toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })
                    : "Unavailable"
                }
              />
              <Button asChild variant="outline" size="sm" className="mt-auto self-start">
                <Link to="/premium">Manage subscription</Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="flex flex-1 flex-col shadow-soft">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-primary" /> Security
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-3">
              <InfoRow label="Sign-in method" value={signInMethod} />
              {profile?.password_enabled ? (
                <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
                  <KeyRound className="mt-0.5 size-3.5 shrink-0" /> Update your password to keep
                  your account secure.
                </p>
              ) : googleConnected ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Your connected Google account is used to sign in.
                </p>
              ) : null}
              {profile?.password_enabled && (
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() => setPasswordDialogOpen(true)}
                >
                  <KeyRound className="size-4" /> Change password
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-4 border-destructive/25 bg-destructive/[0.025] shadow-soft dark:bg-destructive/[0.04]">
        <CardHeader className="px-5 pb-0 pt-4 sm:px-6 sm:pt-5">
          <CardTitle className="text-base text-destructive">Danger zone</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col items-start justify-between gap-3 px-5 pb-4 pt-3 sm:flex-row sm:items-center sm:px-6 sm:pb-5">
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Permanently delete your profile and personal workspace data, including applications,
            resumes, and Calendar events. Necessary billing records are retained without your
            account link; shared CareerOS catalogs remain. This action cannot be undone.
          </p>
          <Button
            variant="destructive"
            className="shrink-0"
            onClick={() => setDeleteDialogOpen(true)}
          >
            <Trash2 className="size-4" /> Delete account
          </Button>
        </CardContent>
      </Card>

      <Dialog
        open={passwordDialogOpen}
        onOpenChange={(open) => {
          setPasswordDialogOpen(open);
          if (!open && !passwordPending) setPasswordError("");
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>
              Enter your current password and choose a new password for your account.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <PasswordField
              id="current-password"
              label="Current password"
              value={currentPassword}
              onChange={setCurrentPassword}
              visible={showCurrentPassword}
              onToggle={() => setShowCurrentPassword((value) => !value)}
              autoComplete="current-password"
            />
            <div>
              <PasswordField
                id="new-password"
                label="New password"
                value={newPassword}
                onChange={setNewPassword}
                visible={showNewPassword}
                onToggle={() => setShowNewPassword((value) => !value)}
                autoComplete="new-password"
              />
              <PasswordRequirements password={newPassword} />
            </div>
            <PasswordField
              id="confirm-new-password"
              label="Confirm new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              visible={showConfirmPassword}
              onToggle={() => setShowConfirmPassword((value) => !value)}
              autoComplete="new-password"
            />
            {passwordError && (
              <p role="alert" className="text-sm text-destructive">
                {passwordError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPasswordDialogOpen(false)}
              disabled={passwordPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void changePassword()}
              disabled={
                passwordPending ||
                !currentPassword ||
                !getPasswordRequirements(newPassword).valid ||
                newPassword !== confirmPassword
              }
            >
              {passwordPending ? "Changing…" : "Change password"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          if (deletePending) return;
          setDeleteDialogOpen(open);
          if (!open) {
            setDeleteConfirmation("");
            setDeletePassword("");
            setDeleteError("");
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Your profile, applications, resumes, calendar events and other personal workspace data
              will be permanently deleted. Shared CareerOS catalogs remain. Necessary billing
              records are retained without your account link.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {profile?.password_enabled ? (
              <PasswordField
                id="delete-current-password"
                label="Current password"
                value={deletePassword}
                onChange={setDeletePassword}
                visible={showCurrentPassword}
                onToggle={() => setShowCurrentPassword((value) => !value)}
                autoComplete="current-password"
              />
            ) : (
              <div className="grid gap-2">
                <Label>Google reauthentication</Label>
                <p className="text-xs text-muted-foreground">
                  {googleReauthCode || googleReauthReady
                    ? "Google identity verified. Continue to confirm deletion."
                    : "Sign in to your connected Google account again to verify your identity."}
                </p>
                {!googleReauthCode && !googleReauthReady && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void startGoogleReauthentication()}
                  >
                    Reauthenticate with Google
                  </Button>
                )}
              </div>
            )}
            <div className="grid gap-2">
              <Label htmlFor="delete-confirmation">Type DELETE to confirm</Label>
              <Input
                id="delete-confirmation"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                autoComplete="off"
              />
            </div>
            {deleteError && (
              <p role="alert" className="text-sm text-destructive">
                {deleteError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
              disabled={deletePending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void deleteAccount()}
              disabled={
                deletePending ||
                deleteConfirmation !== "DELETE" ||
                (profile?.password_enabled
                  ? !deletePassword
                  : !(googleReauthCode || googleReauthReady))
              }
            >
              {deletePending ? "Deleting…" : "Permanently delete account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  visible,
  onToggle,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggle: () => void;
  autoComplete: string;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          className="pr-11"
        />
        <button
          type="button"
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          onClick={onToggle}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium">{value}</span>
    </div>
  );
}
