import { NextResponse } from "next/server";

import { notifyUser } from "@/lib/push-notify";
import { reminderMessage, reminderStageDue, type ReminderRow } from "@/lib/quote-status";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isPushConfigured } from "@/lib/web-push";

export const dynamic = "force-dynamic";

/**
 * Follow-up reminders. Triggered once a day by Vercel Cron (see vercel.json).
 *
 * For every quote that went out and has no answer, the painter gets a browser notification on
 * day 2, 5 and 10 (lib/quote-status.ts REMINDER_DAYS). One notification per painter per run,
 * however many quotes are due. The painter then follows up from their own phone; this job sends
 * nothing to clients.
 *
 * A quote's reminder stage is only advanced when the notification reached at least one device,
 * so painters who turn alerts on later still get the reminder that's due.
 *
 * Auth: Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isPushConfigured()) {
    return NextResponse.json({ ok: true, skipped: "VAPID keys not configured" });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 500 });
  }

  // Only painters with alerts on can be reminded, so start from them.
  const { data: subs, error: subsError } = await admin.from("push_subscriptions").select("user_id");
  if (subsError) {
    return NextResponse.json({ error: subsError.message }, { status: 500 });
  }
  const userIds = [...new Set((subs ?? []).map((s) => s.user_id as string))];

  const now = new Date();
  const result = { painters: userIds.length, notified: 0, quotesReminded: 0, noDevice: 0 };

  for (const userId of userIds) {
    const { data: quotes } = await admin
      .from("quotes")
      .select(
        "id, client_name, project_address, total, is_unlocked, is_latest, sent_at, first_viewed_at, last_viewed_at, view_count, accepted_at, followed_up_at, reminder_count, last_reminder_at",
      )
      .eq("user_id", userId)
      .eq("is_latest", true)
      .is("accepted_at", null);

    const due: { row: ReminderRow; stage: number }[] = [];
    for (const row of (quotes ?? []) as ReminderRow[]) {
      const stage = reminderStageDue(row, now);
      if (stage !== null) due.push({ row, stage });
    }
    if (!due.length) continue;

    // Oldest first, so the notification names the quotes that have waited longest.
    due.sort((a, b) => new Date(a.row.sent_at ?? a.row.first_viewed_at ?? 0).getTime() - new Date(b.row.sent_at ?? b.row.first_viewed_at ?? 0).getTime());

    const delivered = await notifyUser(userId, reminderMessage(due.map((d) => d.row), now));
    if (!delivered) {
      result.noDevice += 1;
      continue;
    }
    result.notified += 1;
    for (const { row, stage } of due) {
      await admin
        .from("quotes")
        .update({ reminder_count: stage, last_reminder_at: now.toISOString() })
        .eq("id", row.id);
      result.quotesReminded += 1;
    }
  }

  return NextResponse.json({ ok: true, ranAt: now.toISOString(), ...result });
}
