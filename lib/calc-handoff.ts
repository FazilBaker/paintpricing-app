/**
 * Calculator to app hand-off.
 *
 * The free calculator on paintpricing.com packs what the painter entered into the
 * URL hash of app.paintpricing.com/from-calc. That page stores it here in
 * localStorage, the painter signs up or logs in, and the quote builder turns it
 * into line items priced at the painter's own rates. The hash never reaches a
 * server, and nothing in the payload identifies anyone.
 *
 * Every value is untrusted: it is clamped and checked against the catalog before
 * it becomes a QuoteItem.
 */

import { CATALOG, resolveSurfaceKey } from "@/lib/catalog";
import { EXTERIOR_TEMPLATES } from "@/lib/constants";
import {
  calculateExteriorSuggested,
  calculateInteriorSuggested,
  createExteriorItem,
  createInteriorItem,
} from "@/lib/quote-engine";
import type {
  ConditionKey,
  ExteriorTemplateKey,
  PaintGradeKey,
  ProfileSettings,
  QuoteItem,
} from "@/lib/types";

export const HANDOFF_KEY = "pp_calc_handoff";
/** A hand-off older than this is dropped rather than surprising the painter later. */
const HANDOFF_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_LINES = 30;

export type CalcHandoffRoom = { name: string; wall: number; ceiling: number; trim: number };
export type CalcHandoffSurface = { name: string; type: string; sqft: number; qty: number };

export type CalcHandoff = {
  v: 1;
  quality: PaintGradeKey;
  condition: ConditionKey;
  coats: number;
  spray: boolean;
  /** The calculator's mid estimate, shown for comparison only. */
  mid: number;
  rooms: CalcHandoffRoom[];
  surfaces: CalcHandoffSurface[];
};

function num(v: unknown, max: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}

function text(v: unknown, fallback: string): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim() : "";
  return (s || fallback).slice(0, 80);
}

/** Validate a decoded payload. Returns null when nothing usable is in it. */
export function parseHandoff(raw: unknown): CalcHandoff | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;

  const quality = (["economy", "standard", "premium"] as const).find((q) => q === r.quality) ?? "standard";
  const condition = (["good", "fair", "poor"] as const).find((c) => c === r.condition) ?? "fair";
  const coats = Math.round(num(r.coats, 4)) || 2;

  const rooms: CalcHandoffRoom[] = (Array.isArray(r.rooms) ? r.rooms : [])
    .slice(0, MAX_LINES)
    .map((x: Record<string, unknown>, i) => ({
      name: text(x?.name, `Room ${i + 1}`),
      wall: num(x?.wall, 20000),
      ceiling: num(x?.ceiling, 10000),
      trim: num(x?.trim, 5000),
    }))
    .filter((x) => x.wall > 0 || x.ceiling > 0 || x.trim > 0);

  const surfaces: CalcHandoffSurface[] = (Array.isArray(r.surfaces) ? r.surfaces : [])
    .slice(0, MAX_LINES)
    .map((x: Record<string, unknown>, i) => ({
      name: text(x?.name, `Surface ${i + 1}`),
      type: typeof x?.type === "string" ? x.type : "",
      sqft: num(x?.sqft, 100000),
      qty: num(x?.qty, 100000),
    }))
    .filter((x) => resolveSurfaceKey(x.type) && (x.sqft > 0 || x.qty > 0));

  if (!rooms.length && !surfaces.length) return null;

  return {
    v: 1,
    quality,
    condition,
    coats,
    spray: r.spray === true,
    mid: Math.round(num(r.mid, 10_000_000)),
    rooms,
    surfaces,
  };
}

/** Decode the base64url JSON the calculator puts after #d= */
export function decodeHandoff(encoded: string): CalcHandoff | null {
  if (!encoded || encoded.length > 20000) return null;
  try {
    const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return parseHandoff(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

export function storeHandoff(handoff: CalcHandoff) {
  try {
    localStorage.setItem(HANDOFF_KEY, JSON.stringify({ savedAt: Date.now(), handoff }));
  } catch {
    // storage full or blocked: the painter just starts with an empty builder
  }
}

export function readHandoff(): CalcHandoff | null {
  try {
    const raw = localStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    const { savedAt, handoff } = JSON.parse(raw);
    if (typeof savedAt !== "number" || Date.now() - savedAt > HANDOFF_MAX_AGE_MS) {
      localStorage.removeItem(HANDOFF_KEY);
      return null;
    }
    return parseHandoff(handoff);
  } catch {
    return null;
  }
}

export function clearHandoff() {
  try {
    localStorage.removeItem(HANDOFF_KEY);
  } catch {
    // ignore
  }
}

/**
 * Turn the calculator's rooms and surfaces into builder items, priced with the
 * painter's own settings. The calculator already took door and window openings
 * out of each room's wall area, so rooms carry no door or window counts here.
 */
export function handoffToItems(handoff: CalcHandoff, settings: ProfileSettings): QuoteItem[] {
  const items: QuoteItem[] = [];

  for (const room of handoff.rooms) {
    const base = createInteriorItem("custom", settings);
    const inputs = {
      ...base.interiorInputs!,
      length: null,
      width: null,
      height: null,
      defaultWallSqFt: Math.round(room.wall),
      defaultCeilingSqFt: Math.round(room.ceiling),
      includeCeiling: room.ceiling > 0,
      trimLinearFeet: Math.round(room.trim),
      doorCount: 0,
      windowCount: 0,
      condition: handoff.condition,
      paintGrade: handoff.quality,
    };
    const { suggestedPrice, scopeDescription } = calculateInteriorSuggested(inputs, settings);
    items.push({
      ...base,
      name: room.name,
      interiorInputs: inputs,
      price: Math.round(suggestedPrice),
      suggestedPrice: Math.round(suggestedPrice),
      scopeDescription,
    });
  }

  for (const surface of handoff.surfaces) {
    const key = resolveSurfaceKey(surface.type) as ExteriorTemplateKey | null;
    if (!key || !(key in EXTERIOR_TEMPLATES)) continue;
    const basis = CATALOG.surfaces[key]?.basis;
    // Area surfaces are entered in square feet; linear and per-item surfaces in
    // their own unit, which is what the calculator's quantity already holds.
    const quantity = basis === "area" ? surface.sqft : surface.qty || surface.sqft;
    if (!(quantity > 0)) continue;

    const base = createExteriorItem(key, settings);
    const inputs = {
      ...base.exteriorInputs!,
      sqFt: Math.round(quantity * 10) / 10,
      coats: handoff.coats,
      useSpray: handoff.spray,
      condition: handoff.condition,
      paintGrade: handoff.quality,
    };
    const { suggestedPrice, scopeDescription } = calculateExteriorSuggested(inputs, key, settings);
    items.push({
      ...base,
      name: surface.name,
      exteriorInputs: inputs,
      price: Math.round(suggestedPrice),
      suggestedPrice: Math.round(suggestedPrice),
      scopeDescription,
    });
  }

  return items;
}
