import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, Download, ExternalLink } from "lucide-react";

import {
  deleteInvoiceAction,
  markInvoiceSentAction,
  recordPaymentAction,
  undoLastPaymentAction,
  updateInvoiceDetailsAction,
  voidInvoiceAction,
} from "@/app/invoice-actions";
import { InvoiceView } from "@/components/invoices/invoice-view";
import { ShareQuoteButton } from "@/components/quotes/share-quote-button";
import { Button } from "@/components/ui/button";
import { getViewer } from "@/lib/auth";
import {
  INVOICE_STATUS_LABEL,
  balanceDue,
  formatInvoiceNumber,
  formatIsoDate,
  formatMoney,
  isOverdue,
  normalizeInvoice,
  todayIso,
} from "@/lib/invoices";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.paintpricing.com";

export default async function InvoiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ invoiceId: string }>;
  searchParams: Promise<{ error?: string; created?: string; saved?: string }>;
}) {
  const { invoiceId } = await params;
  const query = await searchParams;
  const viewer = await getViewer();
  if (!viewer.user) redirect("/login");

  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/dashboard");

  const { data } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .eq("user_id", viewer.user.id)
    .maybeSingle();
  if (!data) redirect("/invoices");

  const invoice = normalizeInvoice(data as Record<string, unknown>);
  const due = balanceDue(invoice);
  const overdue = isOverdue(invoice);
  const shareUrl = `${SITE}/i/${invoice.shareToken}`;
  const paymentLink = viewer.profile?.paymentLink ?? null;
  const paymentInstructions = viewer.profile?.paymentInstructions ?? null;
  const open = invoice.status === "unpaid" || invoice.status === "partly_paid";
  const onShared = markInvoiceSentAction.bind(null, invoice.id);

  return (
    <main className="max-w-[1240px] mx-auto px-7 py-6 pb-20">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm text-[var(--muted)]">
          <Link href="/invoices" className="transition-colors hover:text-[var(--ink)]">Invoices</Link>
          <ChevronRight className="h-3.5 w-3.5 text-[var(--muted-2)]" />
          <span className="font-medium text-[var(--ink)]">{formatInvoiceNumber(invoice.number)}</span>
          {invoice.quoteId && (
            <>
              <span className="text-[var(--muted-2)]">·</span>
              <Link href={`/quotes/${invoice.quoteId}`} className="hover:text-[var(--ink)]">View quote</Link>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {invoice.status !== "void" && (
            <ShareQuoteButton
              shareUrl={shareUrl}
              clientEmail={invoice.client.email}
              clientName={invoice.client.name}
              quoteTitle={`${formatInvoiceNumber(invoice.number)}${invoice.title ? ` for ${invoice.title}` : ""}`}
              documentLabel="invoice"
              onShared={onShared}
            />
          )}
          <Button asChild size="sm" variant="secondary">
            <a href={`/api/invoices/${invoice.id}/pdf`} target="_blank" rel="noopener noreferrer">
              <Download className="h-4 w-4" /> PDF
            </a>
          </Button>
        </div>
      </div>

      {query.created && (
        <div className="mb-4 rounded-[var(--radius)] border border-[var(--success)]/20 bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)]">
          Invoice created. Copy the link or tap Send to email it to your customer.
        </div>
      )}
      {query.saved && (
        <div className="mb-4 rounded-[var(--radius)] border border-[var(--success)]/20 bg-[var(--success-soft)] px-4 py-3 text-sm text-[var(--success)]">
          Saved.
        </div>
      )}
      {query.error && (
        <div className="mb-4 rounded-[var(--radius)] border border-[var(--danger)]/20 bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]">
          {query.error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">What your customer sees</p>
          <InvoiceView invoice={invoice} paymentLink={paymentLink} paymentInstructions={paymentInstructions} preview />
          {!paymentLink && !paymentInstructions && open && (
            <p className="mt-3 rounded-[var(--radius)] bg-[var(--amber-50)] px-4 py-3 text-sm text-[var(--amber-600)]">
              No payment details yet. Add your payment link in{" "}
              <Link href="/settings#getting-paid" className="font-semibold underline">Settings</Link> and this invoice
              gets a Pay now button straight away, even after you have sent it.
            </p>
          )}
        </div>

        <div className="space-y-4">
          {/* Status */}
          <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5" style={{ boxShadow: "var(--shadow-sm)" }}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Status</p>
              <span className={`pp-status pp-status-${overdue ? "overdue" : invoice.status}`}>
                {overdue ? "Overdue" : INVOICE_STATUS_LABEL[invoice.status]}
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold">{formatMoney(invoice.status === "void" ? 0 : due)}</p>
            <p className="text-sm text-[var(--muted)]">
              {invoice.status === "paid" ? "Paid in full" : invoice.status === "void" ? "Void" : "Still owed"}
              {invoice.amountPaid > 0 && invoice.status !== "paid" ? ` · ${formatMoney(invoice.amountPaid)} received` : ""}
            </p>
            <dl className="mt-4 space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-[var(--muted)]">Sent</dt><dd>{invoice.sentAt ? formatIsoDate(invoice.sentAt) : "Not yet"}</dd></div>
              <div className="flex justify-between"><dt className="text-[var(--muted)]">Viewed by customer</dt><dd>{invoice.viewedAt ? formatIsoDate(invoice.viewedAt) : "Not yet"}</dd></div>
            </dl>
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--brand)] hover:underline"
            >
              Open customer page <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Record payment */}
          {open && (
            <form key={`pay-${due}-${invoice.payments.length}`} action={recordPaymentAction} className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5" style={{ boxShadow: "var(--shadow-sm)" }}>
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Record a payment</p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-sm">
                  <span className="text-[var(--muted)]">Amount</span>
                  <input
                    name="amount"
                    inputMode="decimal"
                    defaultValue={due.toFixed(2)}
                    className="mt-1 h-10 w-full rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 font-mono outline-none focus:border-[var(--brand)]"
                  />
                </label>
                <label className="text-sm">
                  <span className="text-[var(--muted)]">Date</span>
                  <input
                    name="date"
                    type="date"
                    defaultValue={todayIso()}
                    className="mt-1 h-10 w-full rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 outline-none focus:border-[var(--brand)]"
                  />
                </label>
              </div>
              <label className="block text-sm">
                <span className="text-[var(--muted)]">Paid by</span>
                <select
                  name="method"
                  defaultValue="Card"
                  className="mt-1 h-10 w-full rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2"
                >
                  {["Card", "PayPal", "Zelle", "Venmo", "Check", "Cash", "Bank transfer", "Other"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              <button className="h-11 w-full rounded-[var(--radius)] bg-[var(--brand)] text-sm font-semibold text-white hover:opacity-90">
                Mark as paid
              </button>
            </form>
          )}

          {invoice.payments.length > 0 && (
            <form action={undoLastPaymentAction}>
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <button className="text-sm text-[var(--muted)] underline-offset-2 hover:underline">
                Undo last payment ({formatMoney(invoice.payments[invoice.payments.length - 1].amount)})
              </button>
            </form>
          )}

          {/* Details */}
          {invoice.status !== "void" && (
            <form action={updateInvoiceDetailsAction} className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5" style={{ boxShadow: "var(--shadow-sm)" }}>
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Details</p>
              <label className="block text-sm">
                <span className="text-[var(--muted)]">Due date</span>
                <input
                  name="dueDate"
                  type="date"
                  defaultValue={invoice.dueDate ?? ""}
                  className="mt-1 h-10 w-full rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 outline-none focus:border-[var(--brand)]"
                />
              </label>
              <label className="block text-sm">
                <span className="text-[var(--muted)]">Note to customer</span>
                <textarea
                  name="notes"
                  maxLength={1000}
                  defaultValue={invoice.notes}
                  placeholder="Thanks for your business!"
                  className="mt-1 min-h-[80px] w-full rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 py-2 outline-none focus:border-[var(--brand)]"
                />
              </label>
              <button className="h-10 rounded-[var(--radius-sm)] border border-[var(--line)] px-4 text-sm font-medium hover:border-[var(--brand)]">
                Save
              </button>
            </form>
          )}

          {/* Danger zone */}
          <div className="flex flex-wrap gap-3 text-sm">
            <form action={voidInvoiceAction}>
              <input type="hidden" name="invoiceId" value={invoice.id} />
              {invoice.status === "void" ? (
                <>
                  <input type="hidden" name="restore" value="1" />
                  <button className="text-[var(--brand)] hover:underline">Restore invoice</button>
                </>
              ) : (
                <button className="text-[var(--muted)] hover:text-[var(--danger)] hover:underline">Void invoice</button>
              )}
            </form>
            {invoice.payments.length === 0 && (
              <form action={deleteInvoiceAction}>
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <button className="text-[var(--muted)] hover:text-[var(--danger)] hover:underline">Delete</button>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
