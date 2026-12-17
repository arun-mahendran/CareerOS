const PROVIDER_NAMES: Record<string, string> = {
  ashby: "Ashby",
  greenhouse: "Greenhouse",
  lever: "Lever",
};

export function adminJobProviderName(source: string) {
  const parts = source.split("·");
  const configuredProvider = parts.length > 1 ? parts.at(-1)?.trim() : source.trim();
  if (!configuredProvider) return "—";

  return PROVIDER_NAMES[configuredProvider.toLowerCase()] ?? (parts.length > 1 ? configuredProvider : "—");
}

export function formatAdminJobPostedDate(value: string | null | undefined) {
  if (!value) return "Posting date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Posting date unavailable" : date.toLocaleDateString();
}
