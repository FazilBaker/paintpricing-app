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

/* ------------------------------------------------------------------------------------------------
 * Follow-up reminders (sent by /api/cron/reminders once a day as a browser notification).
 * ---------------------------------------------------------------------------------------------- */

/** Days after sending when the painter gets nudged. Three nudges, then the app stops. */
export const REMINDER_DAYS = [2, 5, 10] as const;

export type ReminderRow = QuoteTrackingRow & {
  id: string;
  client_name?: string | null;
  project_address?: string | null;
  total?: number | string | null;
  is_latest?: boolean | null;
  reminder_count?: number | null;
  last_reminder_at?: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Which reminder stage a quote should be at now (0 to 3), or null if no reminder is due. Jumps
 * straight to the right stage if the cron missed days, so the painter never gets two in a row.
 */
export function reminderStageDue(row: ReminderRow, now: Date = new Date()): number | null {
  const status = getQuoteStatus(row);
  if (status !== "sent" && status !== "viewed") return null;
  if (row.is_latest === false) return null;

  const sent = row.sent_at ?? row.first_viewed_at;
  if (!sent) return null;
  const ageDays = (now.getTime() - new Date(sent).getTime()) / DAY_MS;

  const done = row.reminder_count ?? 0;
  const stage = REMINDER_DAYS.filter((d) => ageDays >= d).length;
  if (stage <= done) return null;

  // Already nudged today, or the painter followed up on their own in the last 2 days.
  if (row.last_reminder_at && now.getTime() - new Date(row.last_reminder_at).getTime() < 20 * 60 * 60 * 1000) return null;
  if (row.followed_up_at && now.getTime() - new Date(row.followed_up_at).getTime() < 2 * DAY_MS) return null;

  return stage;
}

function money(total: ReminderRow["total"]): string {
  const n = Number(total ?? 0);
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}

function firstName(name?: string | null): string {
  return (name ?? "").trim().split(/\s+/)[0] || "";
}

/** One notification per painter per day, however many quotes are due. */
export function reminderMessage(due: ReminderRow[], now: Date = new Date()): { title: string; body: string; url: string; tag: string } {
  if (due.length === 1) {
    const q = due[0];
    const who = firstName(q.client_name);
    const status = getQuoteStatus(q);
    if (status === "viewed") {
      const n = q.view_count ?? 1;
      return {
        title: `Follow up with ${who || "your client"}?`,
        body: `${who || "Your client"} opened your ${money(q.total)} quote${n > 1 ? ` ${n} times` : ""}. No answer yet, so tap to send a quick text.`,
        url: `/quotes/${q.id}`,
        tag: `reminder-${q.id}`,
      };
    }
    const days = Math.max(1, Math.floor((now.getTime() - new Date(q.sent_at ?? now.toISOString()).getTime()) / DAY_MS));
    return {
      title: `${who || "Your client"} hasn't opened your quote`,
      body: `Your ${money(q.total)} quote${q.project_address ? ` for ${q.project_address}` : ""} went out ${days} days ago. Tap to text them the link again.`,
      url: `/quotes/${q.id}`,
      tag: `reminder-${q.id}`,
    };
  }
  const names = due.slice(0, 2).map((q) => `${firstName(q.client_name) || "Untitled"} (${money(q.total)})`);
  const more = due.length - names.length;
  return {
    title: `${due.length} quotes need a follow-up`,
    body: `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}. A quick text often wins the job.`,
    url: "/dashboard",
    tag: "reminders",
  };
}

/** Live alert when a client opens a quote (first time, or back after a day away). */
export function viewedAlert(q: ReminderRow, returning: boolean) {
  const who = firstName(q.client_name) || "Your client";
  return {
    title: returning ? `${who} is looking at your quote again` : `${who} just opened your quote`,
    body: `${money(q.total)}${q.project_address ? ` · ${q.project_address}` : ""}. ${returning ? "They're thinking about it. Good time to call." : "Good time to check in."}`,
    url: `/quotes/${q.id}`,
    tag: `viewed-${q.id}`,
  };
}

export function acceptedAlert(q: ReminderRow, acceptedName: string) {
  return {
    title: `${acceptedName} accepted your ${money(q.total)} quote`,
    body: `${q.project_address ? `${q.project_address}. ` : ""}Call them to book the work.`,
    url: `/quotes/${q.id}`,
    tag: `accepted-${q.id}`,
  };
}
