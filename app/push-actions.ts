"use server";

import { getViewer } from "@/lib/auth";
import { notifyUser } from "@/lib/push-notify";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isPushConfigured } from "@/lib/web-push";

type IncomingSubscription = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

function clean(sub: IncomingSubscription) {
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!endpoint.startsWith("https://") || endpoint.length > 1000) return null;
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

export type PushActionResult = { ok: true; delivered?: number } | { ok: false; error: string };

/** Turn alerts on for this device. Called right after the browser grants permission. */
export async function savePushSubscriptionAction(sub: IncomingSubscription, userAgent: string): Promise<PushActionResult> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "Please sign in again." };
  if (!isPushConfigured()) return { ok: false, error: "Alerts aren't set up on the server yet." };
  const row = clean(sub);
  if (!row) return { ok: false, error: "Your browser sent an alert setup we couldn't read. Try again." };

  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, error: "Alerts aren't set up on the server yet." };

  // One row per device. If another account used this browser before, it moves to this one.
  const { error } = await admin.from("push_subscriptions").upsert(
    {
      user_id: viewer.user.id,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      user_agent: String(userAgent ?? "").slice(0, 300),
      failure_count: 0,
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    console.error("[push] save failed", error);
    return { ok: false, error: "Couldn't turn alerts on. Try again in a minute." };
  }
  return { ok: true };
}

/** Turn alerts off for this device. */
export async function removePushSubscriptionAction(endpoint: string): Promise<PushActionResult> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "Please sign in again." };
  const admin = createSupabaseAdminClient();
  if (!admin || typeof endpoint !== "string") return { ok: true };
  await admin.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", viewer.user.id);
  return { ok: true };
}

/** "Send me a test" so the painter sees what an alert looks like on their phone. */
export async function sendTestPushAction(): Promise<PushActionResult> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "Please sign in again." };
  const delivered = await notifyUser(viewer.user.id, {
    title: "Alerts are on",
    body: "You'll get a buzz when a client opens or accepts a quote, and when it's time to follow up.",
    url: "/dashboard",
    tag: "test",
  });
  if (!delivered) return { ok: false, error: "The test didn't go through. Turn alerts off and on again." };
  return { ok: true, delivered };
}
