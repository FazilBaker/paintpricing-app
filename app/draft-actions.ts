"use server";

import { getViewer } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BUILDER_DRAFT_MAX_BYTES, parseBuilderDraft } from "@/lib/builder-draft";

export type DraftActionResult = { ok: true; at?: string } | { ok: false; error: string };

/**
 * Keep the quote the painter is building on their account, so it survives a closed tab or a
 * switch from phone to laptop, and the dashboard can offer to finish it. Called by the builder a
 * few seconds after the last change. Uses the painter's own session, so RLS limits it to their row.
 */
export async function saveBuilderDraftAction(draft: unknown): Promise<DraftActionResult> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "signed-out" };

  const at = new Date().toISOString();
  const parsed = parseBuilderDraft(draft, at);
  if (!parsed) return { ok: false, error: "empty" };

  const json = JSON.stringify(parsed);
  if (json.length > BUILDER_DRAFT_MAX_BYTES) return { ok: false, error: "too-big" };

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: false, error: "unconfigured" };

  const { error } = await supabase
    .from("profiles")
    .update({ builder_draft: parsed, builder_draft_at: at })
    .eq("id", viewer.user.id);
  if (error) {
    // Most likely the migration hasn't run yet. The browser copy still works, so stay quiet.
    console.error("[draft] save failed", error.message);
    return { ok: false, error: "save-failed" };
  }
  return { ok: true, at };
}

/** Forget the unfinished quote, when the painter starts fresh. Saving a quote clears it too. */
export async function clearBuilderDraftAction(): Promise<DraftActionResult> {
  const viewer = await getViewer();
  if (!viewer.user) return { ok: false, error: "signed-out" };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { ok: true };
  await supabase
    .from("profiles")
    .update({ builder_draft: null, builder_draft_at: null })
    .eq("id", viewer.user.id);
  return { ok: true };
}
