/**
 * What happened to a quote after the painter made it. Derived from the tracking columns added in
 * supabase/migrations/20261221_quote_tracking.sql. Every field is optional so this keeps working
 * (everything reads as "not sent") if the migration hasn't been run yet.
 */
export type QuoteTrackingRow = {
  is_unlocked?: boolean | null;
  sent_at?: string | null;
  first_viewed_at?: string | null;
  last_viewed_at?: string | null;
  view_count?: number | null;
  accepted_at?: string | null;
  accepted_name?: string | null;
  followed_up_at?: string | null;
};

export type QuoteStatus = "locked" | "draft" | "sent" | "viewed" | "accepted";

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  locked: "Locked",
  draft: "Not sent",
  sent: "Sent",
  viewed: "Viewed",
  accepted: "Accepted",
};

/** Days without an answer before a sent quote is flagged for a follow-up. */
export const FOLLOW_UP_AFTER_DAYS = 2;

export function getQuoteStatus(row: QuoteTrackingRow): QuoteStatus {
  if (row.accepted_at) return "accepted";
  if (!row.is_unlocked) return "locked";
  if (row.first_viewed_at) return "viewed";
  if (row.sent_at) return "sent";
  return "draft";
}

/**
 * A quote needs a follow-up when it went out (or the client opened it, which proves it went out),
 * nobody accepted it, and the last touch from the painter was FOLLOW_UP_AFTER_DAYS or more ago.
 */
export function needsFollowUp(row: QuoteTrackingRow, now: Date = new Date()): boolean {
  const status = getQuoteStatus(row);
  if (status !== "sent" && status !== "viewed") return false;
  const lastTouch = row.followed_up_at ?? row.sent_at ?? row.first_viewed_at;
  if (!lastTouch) return false;
  const ageMs = now.getTime() - new Date(lastTouch).getTime();
  return ageMs >= FOLLOW_UP_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

/** "just now", "5 min ago", "3 hours ago", "yesterday", "4 days ago", then a date. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diffSec = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  const min = Math.round(diffSec / 60);
  if (min < 60) return `${min} min ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(iso));
}

/** One short line for the dashboard row, or null when there's nothing to add. */
export function statusDetail(row: QuoteTrackingRow, now: Date = new Date()): string | null {
  const status = getQuoteStatus(row);
  if (status === "accepted" && row.accepted_at) {
    return `Accepted${row.accepted_name ? ` by ${row.accepted_name}` : ""} ${timeAgo(row.accepted_at, now)}`;
  }
  if (status === "viewed" && row.last_viewed_at) {
    const n = row.view_count ?? 1;
    return `Opened ${n > 1 ? `${n} times, last ` : ""}${timeAgo(row.last_viewed_at, now)}`;
  }
  if (status === "sent" && row.sent_at) return `Sent ${timeAgo(row.sent_at, now)}, not opened yet`;
  return null;
}
