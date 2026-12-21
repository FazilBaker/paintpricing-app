"use server";

import { revalidatePath } from "next/cache";

import { getViewer } from "@/lib/auth";
import { notifyUser } from "@/lib/push-notify";
import { acceptedAlert, viewedAlert } from "@/lib/quote-status";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";

/*
 * Quote tracking actions. None of these send email or rely on any outside service: everything is
 * a row update in our own database. Every call is wrapped so a failure (including the tracking
 * columns not existing yet) is logged and swallowed, never thrown into the page.
 */

const REVISIT_GAP_MS = 30 * 60 * 1000; // repeat opens within 30 min count as one visit

/** Called from the public client page after it renders in a real browser (link-preview bots don't run JS). */
export async function recordQuoteViewAction(token: string): Promise<void> {
  try {
    if (!token || token.length > 64) return;
    const admin = createSupabaseAdminClient();
    if (!admin) return;

    const { data: quote } = await admin
      .from("quotes")
      .select("id, user_id, client_name, project_address, total, view_count, first_viewed_at, last_viewed_at")
      .eq("share_token", token)
      .single();
    if (!quote) return;

    // The painter checking their own link is not a client view.
    const viewer = await getViewer();
    if (viewer.user && viewer.user.id === quote.user_id) return;

    const now = new Date();
    const last = quote.last_viewed_at ? new Date(quote.last_viewed_at).getTime() : 0;
    const isNewVisit = now.getTime() - last >= REVISIT_GAP_MS;

    await admin
      .from("quotes")
      .update({
        first_viewed_at: quote.first_viewed_at ?? now.toISOString(),
        last_viewed_at: now.toISOString(),
        view_count: (quote.view_count ?? 0) + (isNewVisit ? 1 : 0),
      })
      .eq("id", quote.id);

    revalidatePath("/dashboard");

    // Buzz the painter on the first open, and when the client comes back after a day away
    // (a strong sign they're deciding). Not on every refresh.
    const returning = Boolean(quote.last_viewed_at) && now.getTime() - last >= 24 * 60 * 60 * 1000;
    if (!quote.first_viewed_at || returning) {
      await notifyUser(quote.user_id, viewedAlert(quote, returning));
    }
  } catch (err) {
    console.error("[recordQuoteView] failed", err);
  }
}

/**
 * The painter opened their own quote with ?preview=1 to see what the client sees. Nothing is
 * recorded as a view; the painter just gets the same alert a real open would send, so they feel
 * it working before a real client ever opens one. Only while the quote has no real opens and
 * isn't accepted, so a preview link can't be used to spam alerts on a live quote.
 */
export async function recordQuotePreviewAction(token: string): Promise<{ alerted: boolean }> {
  try {
    if (!token || token.length > 64) return { alerted: false };
    const admin = createSupabaseAdminClient();
    if (!admin) return { alerted: false };
    const { data: quote } = await admin
      .from("quotes")
      .select("id, user_id, client_name, project_address, total, view_count, accepted_at")
      .eq("share_token", token)
      .single();
    if (!quote || quote.accepted_at || (quote.view_count ?? 0) > 0) return { alerted: false };

    const alert = viewedAlert(quote, false);
    const delivered = await notifyUser(quote.user_id, {
      ...alert,
      body: "This is a preview. You'll get this same alert the moment your client opens the real link.",
      tag: `preview-${quote.id}`,
    });
    return { alerted: delivered > 0 };
  } catch (err) {
    console.error("[recordQuotePreview] failed", err);
    return { alerted: false };
  }
}

export type AcceptResult = { ok: true; acceptedAt: string; name: string } | { ok: false; error: string };

/** The client typed their name and tapped Accept on the public page. */
export async function acceptQuoteAction(token: string, rawName: string): Promise<AcceptResult> {
  const name = String(rawName ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (name.length < 2) return { ok: false, error: "Please type your full name to accept." };

  try {
    const admin = createSupabaseAdminClient();
    if (!admin) return { ok: false, error: "We couldn't record that right now. Please call or text instead." };

    const { data: quote, error } = await admin
      .from("quotes")
      .select("id, user_id, client_name, project_address, total, is_unlocked, is_latest, accepted_at, accepted_name")
      .eq("share_token", token)
      .single();
    if (error || !quote) return { ok: false, error: "This quote link is no longer valid." };
    if (!quote.is_unlocked) return { ok: false, error: "This is a sample quote and can't be accepted yet." };
    if (quote.is_latest === false) {
      return { ok: false, error: "This quote has been updated. Please ask for the latest link." };
    }
    if (quote.accepted_at) {
      return { ok: true, acceptedAt: quote.accepted_at, name: quote.accepted_name ?? name };
    }

    const acceptedAt = new Date().toISOString();
    const { error: updateError } = await admin
      .from("quotes")
      .update({ accepted_at: acceptedAt, accepted_name: name })
      .eq("id", quote.id)
      .is("accepted_at", null);
    if (updateError) {
      console.error("[acceptQuote] update failed", updateError);
      return { ok: false, error: "We couldn't record that right now. Please call or text instead." };
    }

    revalidatePath("/dashboard");
    revalidatePath(`/quotes/${quote.id}`);
    await notifyUser(quote.user_id, acceptedAlert(quote, name));
    return { ok: true, acceptedAt, name };
  } catch (err) {
    console.error("[acceptQuote] failed", err);
    return { ok: false, error: "We couldn't record that right now. Please call or text instead." };
  }
}

/** The painter copied, shared or emailed the link, or downloaded the PDF. First time only. */
export async function markQuoteSentAction(quoteId: string): Promise<void> {
  try {
    const viewer = await getViewer();
    if (!viewer.user || !quoteId) return;
    const supabase = await createSupabaseServerClient();
    if (!supabase) return;
    await supabase
      .from("quotes")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", quoteId)
      .eq("user_id", viewer.user.id)
      .is("sent_at", null);
    revalidatePath("/dashboard");
    revalidatePath(`/quotes/${quoteId}`);
  } catch (err) {
    console.error("[markQuoteSent] failed", err);
  }
}

/** The painter tapped a Follow up button (the message itself goes from their own phone or mail app). */
export async function markQuoteFollowedUpAction(quoteId: string): Promise<void> {
  try {
    const viewer = await getViewer();
    if (!viewer.user || !quoteId) return;
    const supabase = await createSupabaseServerClient();
    if (!supabase) return;
    const now = new Date().toISOString();
    await supabase
      .from("quotes")
      .update({ followed_up_at: now })
      .eq("id", quoteId)
      .eq("user_id", viewer.user.id);
    // A follow-up means it was sent, even if they never used our share buttons.
    await supabase
      .from("quotes")
      .update({ sent_at: now })
      .eq("id", quoteId)
      .eq("user_id", viewer.user.id)
      .is("sent_at", null);
    revalidatePath("/dashboard");
    revalidatePath(`/quotes/${quoteId}`);
  } catch (err) {
    console.error("[markQuoteFollowedUp] failed", err);
  }
}
