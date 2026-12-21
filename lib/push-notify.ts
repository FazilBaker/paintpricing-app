import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isPushConfigured, sendPush, type PushMessage } from "@/lib/web-push";

/** After this many failed sends in a row a device is dropped. */
const MAX_FAILURES = 5;

type SubRow = { id: string; endpoint: string; p256dh: string; auth: string; failure_count: number | null };

/**
 * Send one notification to every device the painter turned alerts on for. Never throws: alerts are
 * a nice-to-have and must never break the page or action that triggered them. Returns how many
 * devices got it.
 */
export async function notifyUser(userId: string, message: PushMessage): Promise<number> {
  try {
    if (!isPushConfigured()) return 0;
    const admin = createSupabaseAdminClient();
    if (!admin) return 0;

    const { data: subs, error } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, failure_count")
      .eq("user_id", userId);
    if (error || !subs?.length) return 0;

    let delivered = 0;
    await Promise.all(
      (subs as SubRow[]).map(async (sub) => {
        const result = await sendPush(sub, message);
        if (result.ok) {
          delivered += 1;
          await admin
            .from("push_subscriptions")
            .update({ last_success_at: new Date().toISOString(), failure_count: 0 })
            .eq("id", sub.id);
          return;
        }
        const failures = (sub.failure_count ?? 0) + 1;
        if (result.gone || failures >= MAX_FAILURES) {
          await admin.from("push_subscriptions").delete().eq("id", sub.id);
        } else {
          await admin.from("push_subscriptions").update({ failure_count: failures }).eq("id", sub.id);
        }
        console.error("[push] send failed", { status: result.status, gone: result.gone, error: result.error });
      }),
    );
    return delivered;
  } catch (err) {
    console.error("[push] notifyUser failed", err);
    return 0;
  }
}
