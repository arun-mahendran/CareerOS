const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * Formats completed elapsed units. Approximate calendar units use fixed blocks:
 * one month is 30 days and one year is 365 days; leap years are ignored.
 */
export function formatRelativeTime(timestamp: string | null | undefined, now = new Date()): string | null {
  if (!timestamp) return null;
  const time = new Date(timestamp).getTime();
  const currentTime = now.getTime();
  if (!Number.isFinite(time) || !Number.isFinite(currentTime)) return null;

  const elapsed = Math.max(0, currentTime - time);
  if (elapsed < MINUTE_MS) return "Just now";

  const minutes = Math.floor(elapsed / MINUTE_MS);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;

  const hours = Math.floor(elapsed / HOUR_MS);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;

  const days = Math.floor(elapsed / DAY_MS);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  if (days < 365) {
    const months = Math.floor(days / 30);
    return `${months} ${months === 1 ? "month" : "months"} ago`;
  }

  const years = Math.floor(days / 365);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}
