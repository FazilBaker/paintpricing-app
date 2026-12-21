import type { QuoteDraftPayload } from "@/lib/types";
import { resolveBaseCleanup, resolveBaseSupplies, resolveMinimumTopUp } from "@/lib/utils";

/* ── Quote lifecycle ─────────────────────────────────────────────────────────────────────────── */

/* ── Invoices ─────────────────────────────────────────────────────────────────────────────────── */

export type InvoiceKind = "full" | "deposit" | "balance";
export type InvoiceStatus = "unpaid" | "partly_paid" | "paid" | "void";

export type InvoiceLine = { label: string; amount: number };

export type InvoicePayment = {
  amount: number;
  method: string;
  date: string; // YYYY-MM-DD
  recordedAt: string;
};

export type InvoiceClient = {
  name: string;
  email: string;
  phone: string;
  address: string;
};

export type InvoiceBranding = QuoteDraftPayload["branding"];

export type InvoiceRecord = {
  id: string;
  userId: string;
  quoteId: string | null;
  number: number;
  kind: InvoiceKind;
  status: InvoiceStatus;
  title: string;
  client: InvoiceClient;
  branding: InvoiceBranding;
  lines: InvoiceLine[];
  amount: number;
  amountPaid: number;
  issueDate: string;
  dueDate: string | null;
  notes: string;
  payments: InvoicePayment[];
  paidAt: string | null;
  shareToken: string;
  sentAt: string | null;
  viewedAt: string | null;
  createdAt: string;
};

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  unpaid: "Unpaid",
  partly_paid: "Partly paid",
  paid: "Paid",
  void: "Void",
};

export const INVOICE_KIND_LABEL: Record<InvoiceKind, string> = {
  full: "Invoice",
  deposit: "Deposit invoice",
  balance: "Balance invoice",
};

export function normalizeInvoice(row: Record<string, unknown>): InvoiceRecord {
  const client = (row.client ?? {}) as Partial<InvoiceClient>;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    quoteId: (row.quote_id as string | null) ?? null,
    number: Number(row.number ?? 0),
    kind: (row.kind as InvoiceKind) ?? "full",
    status: (row.status as InvoiceStatus) ?? "unpaid",
    title: String(row.title ?? ""),
    client: {
      name: client.name ?? "",
      email: client.email ?? "",
      phone: client.phone ?? "",
      address: client.address ?? "",
    },
    branding: (row.branding ?? { businessName: "", businessEmail: "", phone: "" }) as InvoiceBranding,
    lines: Array.isArray(row.lines) ? (row.lines as InvoiceLine[]) : [],
    amount: Number(row.amount ?? 0),
    amountPaid: Number(row.amount_paid ?? 0),
    issueDate: String(row.issue_date ?? ""),
    dueDate: (row.due_date as string | null) ?? null,
    notes: String(row.notes ?? ""),
    payments: Array.isArray(row.payments) ? (row.payments as InvoicePayment[]) : [],
    paidAt: (row.paid_at as string | null) ?? null,
    shareToken: String(row.share_token ?? ""),
    sentAt: (row.sent_at as string | null) ?? null,
    viewedAt: (row.viewed_at as string | null) ?? null,
    createdAt: String(row.created_at ?? ""),
  };
}

export function formatInvoiceNumber(n: number) {
  return `INV-${String(n).padStart(4, "0")}`;
}

/** Round to cents. Every stored amount goes through this. */
export function cents(value: number) {
  return Math.round(value * 100) / 100;
}

export function balanceDue(invoice: Pick<InvoiceRecord, "amount" | "amountPaid" | "status">) {
  if (invoice.status === "void") return 0;
  return Math.max(0, cents(invoice.amount - invoice.amountPaid));
}

/** Overdue = unpaid or partly paid, with a due date before today (dates compared as YYYY-MM-DD). */
export function isOverdue(invoice: Pick<InvoiceRecord, "status" | "dueDate">, today = todayIso()) {
  return (
    (invoice.status === "unpaid" || invoice.status === "partly_paid") &&
    !!invoice.dueDate &&
    invoice.dueDate < today
  );
}

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Format a YYYY-MM-DD date without timezone drift (new Date("2026-12-22") is UTC midnight). */
export function formatIsoDate(iso: string | null) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(value);
}

/**
 * The quote, broken into the lines a customer already saw on it. Sums to the quote grand total:
 * the last line absorbs any rounding difference so the invoice can never disagree with the quote.
 */
export function quoteLines(payload: QuoteDraftPayload, quoteTotal: number): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  const items = payload.items ?? [];
  if (items.length) {
    for (const item of items) lines.push({ label: item.name || "Painting", amount: cents(item.price ?? 0) });
  } else {
    for (const room of payload.summary.rooms ?? []) lines.push({ label: room.name, amount: cents(room.roomSubtotal) });
  }
  const cleanup = resolveBaseCleanup(payload.summary);
  if (cleanup > 0) lines.push({ label: "Job setup and cleanup", amount: cents(cleanup) });
  const supplies = resolveBaseSupplies(payload.summary);
  if (supplies > 0) lines.push({ label: "Supplies", amount: cents(supplies) });
  const minimum = resolveMinimumTopUp(payload.summary);
  if (minimum > 0) lines.push({ label: "Minimum job charge", amount: cents(minimum) });
  const discount = payload.summary.discount ?? 0;
  if (discount > 0) lines.push({ label: "Discount", amount: -cents(discount) });
  if (payload.summary.taxTotal > 0) lines.push({ label: "Tax", amount: cents(payload.summary.taxTotal) });

  const total = cents(quoteTotal);
  const sum = cents(lines.reduce((acc, l) => acc + l.amount, 0));
  const diff = cents(total - sum);
  if (lines.length === 0) {
    lines.push({ label: payload.client.quoteTitle || "Painting work", amount: total });
  } else if (Math.abs(diff) >= 0.01) {
    // Legacy quotes can drift by a few cents (or more for very old room-based shapes). Never let
    // the invoice show a total that differs from the quote the customer accepted.
    lines.push({ label: "Adjustment to match quote total", amount: diff });
  }
  return lines;
}

/**
 * Payment link with the amount filled in where the provider supports it in the URL.
 * PayPal.me: https://paypal.me/name/123.45USD. Anything else is returned unchanged.
 */
export function paymentHref(link: string | null | undefined, amount: number): string | null {
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if ((host === "paypal.me" || host === "paypal.com") && amount > 0) {
    const parts = url.pathname.split("/").filter(Boolean);
    // paypal.me/<name> or paypal.com/paypalme/<name>
    const nameIndex = host === "paypal.me" ? 0 : parts[0]?.toLowerCase() === "paypalme" ? 1 : -1;
    if (nameIndex >= 0 && parts[nameIndex]) {
      const base = host === "paypal.me" ? `https://paypal.me/${parts[0]}` : `https://www.paypal.com/paypalme/${parts[1]}`;
      return `${base}/${amount.toFixed(2)}USD`;
    }
  }
  return url.toString();
}

/** Short provider name for the button label. */
export function paymentProvider(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const host = new URL(link).hostname.replace(/^www\./, "").toLowerCase();
    if (host.endsWith("paypal.me") || host.endsWith("paypal.com")) return "PayPal";
    if (host.endsWith("stripe.com")) return "card";
    if (host.endsWith("square.link") || host.endsWith("squareup.com") || host.endsWith("square.site")) return "card";
    if (host.endsWith("venmo.com")) return "Venmo";
    if (host.endsWith("cash.app")) return "Cash App";
    return null;
  } catch {
    return null;
  }
}

/** Validate a painter-entered payment link. Returns the cleaned URL or an error message. */
export function validatePaymentLink(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:") return { ok: false, error: "Payment link must start with https://" };
    if (!url.hostname.includes(".")) return { ok: false, error: "That payment link does not look like a web address." };
    if (url.toString().length > 500) return { ok: false, error: "Payment link is too long." };
    return { ok: true, value: url.toString() };
  } catch {
    return { ok: false, error: "That payment link does not look like a web address." };
  }
}
