import type { QuoteClientInfo, QuoteItem } from "@/lib/types";

/**
 * The quote a painter is still building, as saved on their profile (builder_draft, added in
 * supabase/migrations/20261224_builder_draft.sql). The builder writes it a few seconds after each
 * change; saving the quote for real clears it.
 */
export type BuilderDraft = {
  client: QuoteClientInfo;
  items: QuoteItem[];
  discount: { type: "flat" | "percent"; value: number };
  /** Grand total when it was saved, for the dashboard card. Display only, never trusted. */
  total: number;
  /** ISO time of the save. */
  at: string;
};

/** Generous for a big exterior job, small enough that a runaway client can't stuff the row. */
export const BUILDER_DRAFT_MAX_BYTES = 200_000;

/** Shape-checks a draft from the database or the browser. Anything odd reads as no draft. */
export function parseBuilderDraft(raw: unknown, at?: string | null): BuilderDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<BuilderDraft>;
  if (!Array.isArray(d.items) || d.items.length === 0) return null;
  if (!d.client || typeof d.client !== "object") return null;
  const discount =
    d.discount && (d.discount.type === "flat" || d.discount.type === "percent") && Number.isFinite(Number(d.discount.value))
      ? { type: d.discount.type, value: Number(d.discount.value) }
      : { type: "flat" as const, value: 0 };
  return {
    client: d.client as QuoteClientInfo,
    items: d.items as QuoteItem[],
    discount,
    total: Number.isFinite(Number(d.total)) ? Number(d.total) : 0,
    at: String(at ?? d.at ?? new Date(0).toISOString()),
  };
}
