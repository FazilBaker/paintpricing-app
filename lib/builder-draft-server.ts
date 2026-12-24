import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseBuilderDraft, type BuilderDraft } from "@/lib/builder-draft";

/**
 * The signed-in painter's unfinished quote, or null. Selects the two columns by name and treats
 * any error (including the columns not existing yet) as no draft, so pages never break on it.
 */
export async function getBuilderDraft(userId: string): Promise<BuilderDraft | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("builder_draft, builder_draft_at")
    .eq("id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return parseBuilderDraft(data.builder_draft, data.builder_draft_at as string | null);
}
