"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getViewer } from "@/lib/auth";
import {
  addDaysIso,
  cents,
  formatInvoiceNumber,
  normalizeInvoice,
  quoteLines,
  todayIso,
  type InvoiceKind,
  type InvoiceLine,
  type InvoicePayment,
} from "@/lib/invoices";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import type { QuoteDraftPayload } from "@/lib/types";

/*
 * Invoices.
 *
 * Pattern (same as unlockQuoteAction): read through the caller's own session first, which RLS limits
 * to their own rows, so a successful read IS the ownership check. Then write with the admin client,
 * because the database refuses invoice writes from browser sessions
 * (supabase/migrations/20261222_jobs_and_invoices.sql).
 */

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.paintpricing.com";

function back(path: string, error?: string): never {
  redirect(error ? `${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(error)}` : path);
}

function shareToken(length = 12): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}

async function ownerContext() {
  const viewer = await getViewer();
  if (!viewer.user || !viewer.profile) redirect("/login");
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) back("/dashboard", "Server configuration error.");
  return { viewer, user: viewer.user, profile: viewer.profile, supabase, admin };
}

/** Ids of every version of the job this quote belongs to. Invoices hang off any of them. */
async function familyIds(
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>,
  userId: string,
  quote: { id: string; parent_quote_id: string | null },
) {
  const rootId = quote.parent_quote_id ?? quote.id;
  const { data } = await supabase
    .from("quotes")
    .select("id")
    .or(`id.eq.${rootId},parent_quote_id.eq.${rootId}`)
    .eq("user_id", userId);
  const ids = (data ?? []).map((r) => String(r.id));
  return ids.length ? ids : [quote.id];
}

/* ── Invoices ─────────────────────────────────────────────────────────────────────────────────── */

export async function createInvoiceAction(formData: FormData) {
  const { user, supabase, admin } = await ownerContext();
  const quoteId = String(formData.get("quoteId") ?? "");
  const mode = String(formData.get("mode") ?? "remaining"); // "remaining" | "deposit"
  const path = `/quotes/${quoteId}`;

  const { data: quote } = await supabase
    .from("quotes")
    .select("id, parent_quote_id, is_unlocked, is_latest, total, quote_data, accepted_at")
    .eq("id", quoteId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!quote) back("/dashboard");
  if (!quote.is_unlocked) back(path, "Unlock this quote before invoicing it.");
  if (!quote.is_latest) back(path, "Invoice the latest version of this quote.");

  const payload = quote.quote_data as QuoteDraftPayload;
  const quoteTotal = cents(Number(quote.total ?? 0));
  const ids = await familyIds(supabase, user.id, quote);

  const { data: priorRows } = await supabase
    .from("invoices")
    .select("number, kind, amount, status")
    .in("quote_id", ids)
    .neq("status", "void")
    .order("number", { ascending: true });
  const prior = priorRows ?? [];
  const invoicedSoFar = cents(prior.reduce((acc, r) => acc + Number(r.amount ?? 0), 0));
  const remaining = cents(quoteTotal - invoicedSoFar);
  if (remaining <= 0) back(path, "This job is already fully invoiced.");

  const title = payload.client.quoteTitle || "Painting work";
  let kind: InvoiceKind;
  let lines: InvoiceLine[];
  let amount: number;

  if (mode === "deposit") {
    const raw = Number(String(formData.get("depositAmount") ?? "").replace(/[$,\s]/g, ""));
    if (!Number.isFinite(raw) || raw <= 0) back(path, "Enter a deposit amount.");
    amount = cents(raw);
    if (amount >= remaining) back(path, "A deposit must be less than the amount left to invoice. Use a full invoice instead.");
    kind = "deposit";
    lines = [{ label: `Deposit for ${title}`, amount }];
  } else {
    amount = remaining;
    if (prior.length === 0) {
      kind = "full";
      lines = quoteLines(payload, quoteTotal);
    } else {
      kind = "balance";
      lines = [
        ...quoteLines(payload, quoteTotal),
        ...prior.map((r) => ({
          label: `Less ${formatInvoiceNumber(Number(r.number))}${r.kind === "deposit" ? " (deposit)" : ""}`,
          amount: -cents(Number(r.amount ?? 0)),
        })),
      ];
    }
  }

  const dueDays = Math.min(90, Math.max(0, Math.round(Number(formData.get("dueDays") ?? 7)) || 0));
  const issue = todayIso();
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000);

  // Per-painter sequential numbers. Unique (user_id, number) makes a race fail instead of
  // duplicating, so retry a couple of times.
  let insertedId: string | null = null;
  for (let attempt = 0; attempt < 3 && !insertedId; attempt++) {
    const { data: last } = await admin
      .from("invoices")
      .select("number")
      .eq("user_id", user.id)
      .order("number", { ascending: false })
      .limit(1)
      .maybeSingle();
    const number = Number(last?.number ?? 0) + 1;
    const { data, error } = await admin
      .from("invoices")
      .insert({
        user_id: user.id,
        quote_id: quote.id,
        number,
        kind,
        status: "unpaid",
        title,
        client: {
          name: payload.client.customerName ?? "",
          email: payload.client.customerEmail ?? "",
          phone: payload.client.customerPhone ?? "",
          address: payload.client.projectAddress ?? "",
        },
        branding: payload.branding,
        lines,
        amount,
        issue_date: issue,
        due_date: addDaysIso(issue, dueDays),
        notes,
        share_token: shareToken(),
      })
      .select("id")
      .single();
    if (data?.id) insertedId = String(data.id);
    else if (error && error.code !== "23505") back(path, "Could not create the invoice.");
  }
  if (!insertedId) back(path, "Could not create the invoice. Please try again.");

  // Invoicing a quote means the customer said yes. Record it (the same column the client-side
  // Accept button writes), which also stops follow-up reminders for this job.
  if (!quote.accepted_at) {
    await admin
      .from("quotes")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", quote.id)
      .is("accepted_at", null);
  }

  revalidatePath(path);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  redirect(`/invoices/${insertedId}?created=1`);
}

async function loadOwnInvoice(invoiceId: string) {
  const ctx = await ownerContext();
  const { data } = await ctx.supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("user_id", ctx.user.id)
    .maybeSingle();
  if (!data) back("/invoices");
  return { ...ctx, invoice: normalizeInvoice(data as Record<string, unknown>) };
}

export async function recordPaymentAction(formData: FormData) {
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const path = `/invoices/${invoiceId}`;
  const { admin, user, invoice } = await loadOwnInvoice(invoiceId);
  if (invoice.status === "void") back(path, "This invoice is void.");

  const balance = cents(invoice.amount - invoice.amountPaid);
  const amount = cents(Number(String(formData.get("amount") ?? "").replace(/[$,\s]/g, "")));
  if (!Number.isFinite(amount) || amount <= 0) back(path, "Enter the amount you received.");
  if (amount > balance + 0.001) back(path, `That is more than the balance due.`);

  const method = String(formData.get("method") ?? "").trim().slice(0, 40) || "Other";
  const dateRaw = String(formData.get("date") ?? "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayIso();

  const payments: InvoicePayment[] = [
    ...invoice.payments,
    { amount, method, date, recordedAt: new Date().toISOString() },
  ];
  const paid = cents(invoice.amountPaid + amount);
  const fullyPaid = paid >= invoice.amount - 0.001;

  const { error } = await admin
    .from("invoices")
    .update({
      payments,
      amount_paid: paid,
      status: fullyPaid ? "paid" : "partly_paid",
      paid_at: fullyPaid ? new Date(`${date}T12:00:00Z`).toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invoiceId)
    .eq("user_id", user.id);
  if (error) back(path, "Could not record the payment.");

  revalidatePath(path);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  back(path);
}

export async function undoLastPaymentAction(formData: FormData) {
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const path = `/invoices/${invoiceId}`;
  const { admin, user, invoice } = await loadOwnInvoice(invoiceId);
  if (!invoice.payments.length) back(path);

  const payments = invoice.payments.slice(0, -1);
  const paid = cents(payments.reduce((acc, p) => acc + Number(p.amount ?? 0), 0));
  await admin
    .from("invoices")
    .update({
      payments,
      amount_paid: paid,
      status: invoice.status === "void" ? "void" : paid <= 0 ? "unpaid" : paid >= invoice.amount - 0.001 ? "paid" : "partly_paid",
      paid_at: paid >= invoice.amount - 0.001 ? invoice.paidAt : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", invoiceId)
    .eq("user_id", user.id);

  revalidatePath(path);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  back(path);
}

export async function updateInvoiceDetailsAction(formData: FormData) {
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const path = `/invoices/${invoiceId}`;
  const { admin, user } = await loadOwnInvoice(invoiceId);

  const dueRaw = String(formData.get("dueDate") ?? "");
  const due = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : null;
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 1000);

  await admin
    .from("invoices")
    .update({ due_date: due, notes, updated_at: new Date().toISOString() })
    .eq("id", invoiceId)
    .eq("user_id", user.id);

  revalidatePath(path);
  revalidatePath("/invoices");
  back(`${path}?saved=1`);
}

export async function voidInvoiceAction(formData: FormData) {
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const path = `/invoices/${invoiceId}`;
  const { admin, user, invoice } = await loadOwnInvoice(invoiceId);

  const restore = formData.get("restore") === "1";
  const status = restore
    ? invoice.amountPaid <= 0
      ? "unpaid"
      : invoice.amountPaid >= invoice.amount - 0.001
        ? "paid"
        : "partly_paid"
    : "void";

  await admin
    .from("invoices")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", invoiceId)
    .eq("user_id", user.id);

  revalidatePath(path);
  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  if (invoice.quoteId) revalidatePath(`/quotes/${invoice.quoteId}`);
  back(path);
}

export async function deleteInvoiceAction(formData: FormData) {
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const path = `/invoices/${invoiceId}`;
  const { admin, user, invoice } = await loadOwnInvoice(invoiceId);
  if (invoice.payments.length) back(path, "This invoice has payments recorded. Void it instead of deleting it.");

  await admin.from("invoices").delete().eq("id", invoiceId).eq("user_id", user.id);

  revalidatePath("/invoices");
  revalidatePath("/dashboard");
  if (invoice.quoteId) {
    revalidatePath(`/quotes/${invoice.quoteId}`);
    redirect(`/quotes/${invoice.quoteId}`);
  }
  redirect("/invoices");
}

/** Background, from the share buttons on the invoice page. */
export async function markInvoiceSentAction(invoiceId: string) {
  try {
    const viewer = await getViewer();
    const supabase = await createSupabaseServerClient();
    const admin = createSupabaseAdminClient();
    if (!viewer.user || !supabase || !admin || !invoiceId) return;
    const { data } = await supabase
      .from("invoices")
      .select("id, sent_at")
      .eq("id", invoiceId)
      .eq("user_id", viewer.user.id)
      .maybeSingle();
    if (!data || data.sent_at) return;
    await admin.from("invoices").update({ sent_at: new Date().toISOString() }).eq("id", invoiceId);
    revalidatePath(`/invoices/${invoiceId}`);
  } catch {
    // non-fatal
  }
}
