import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";

import { createInvoiceAction } from "@/app/invoice-actions";
import {
  INVOICE_KIND_LABEL,
  INVOICE_STATUS_LABEL,
  balanceDue,
  cents,
  formatInvoiceNumber,
  formatMoney,
  isOverdue,
  type InvoiceRecord,
} from "@/lib/invoices";

/**
 * Invoices for this job (every version of the quote), and the one-tap way to create the next one.
 * The default is "invoice what is left", which is the full amount the first time and the balance
 * after a deposit, so the painter never does the subtraction.
 */
export function QuoteInvoicesCard({
  quoteId,
  quoteTotal,
  invoices,
  canInvoice,
  isLatest,
  hasPaymentSetup,
}: {
  quoteId: string;
  quoteTotal: number;
  invoices: InvoiceRecord[];
  canInvoice: boolean;
  isLatest: boolean;
  hasPaymentSetup: boolean;
}) {
  const live = invoices.filter((i) => i.status !== "void");
  const invoiced = cents(live.reduce((acc, i) => acc + i.amount, 0));
  const collected = cents(live.reduce((acc, i) => acc + i.amountPaid, 0));
  const remaining = cents(quoteTotal - invoiced);
  const suggestions = [25, 33, 50].map((p) => ({ p, amount: Math.round((quoteTotal * p) / 100) }));

  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5" style={{ boxShadow: "var(--shadow-sm)" }}>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Invoices</p>
        {live.length > 0 && (
          <span className="font-mono text-xs text-[var(--muted)]">
            {formatMoney(collected)} of {formatMoney(quoteTotal)} paid
          </span>
        )}
      </div>

      {invoices.length > 0 && (
        <div className="mb-4 space-y-1.5">
          {invoices.map((inv) => {
            const overdue = isOverdue(inv);
            return (
              <Link
                key={inv.id}
                href={`/invoices/${inv.id}`}
                className="flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] px-3 py-2 text-sm transition hover:border-[var(--navy-500)]"
              >
                <FileText className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{formatInvoiceNumber(inv.number)}</span>
                  <span className="ml-1.5 text-xs text-[var(--muted)]">{INVOICE_KIND_LABEL[inv.kind]}</span>
                </span>
                <span className={`pp-status pp-status-${overdue ? "overdue" : inv.status}`}>
                  {overdue ? "Overdue" : INVOICE_STATUS_LABEL[inv.status]}
                </span>
                <span className="font-mono text-sm">{formatMoney(inv.status === "paid" ? inv.amount : balanceDue(inv) || inv.amount)}</span>
                <ChevronRight className="h-4 w-4 text-[var(--muted-2)]" />
              </Link>
            );
          })}
        </div>
      )}

      {!canInvoice ? (
        <p className="text-sm text-[var(--muted)]">Unlock this quote to invoice it.</p>
      ) : !isLatest ? (
        <p className="text-sm text-[var(--muted)]">Open the latest version of this quote to invoice it.</p>
      ) : remaining <= 0 ? (
        <p className="text-sm text-[var(--muted)]">This job is fully invoiced.</p>
      ) : (
        <form action={createInvoiceAction} className="space-y-3">
          <input type="hidden" name="quoteId" value={quoteId} />

          <fieldset className="space-y-2">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] px-3 py-2.5 text-sm has-[:checked]:border-[var(--brand)] has-[:checked]:bg-[var(--brand-soft)]">
              <input type="radio" name="mode" value="remaining" defaultChecked className="mt-0.5 accent-[var(--brand)]" />
              <span>
                <span className="font-medium">{live.length ? "Invoice the balance" : "Invoice the full amount"}</span>
                <span className="block font-mono text-xs text-[var(--muted)]">{formatMoney(remaining)}</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border border-[var(--line)] px-3 py-2.5 text-sm has-[:checked]:border-[var(--brand)] has-[:checked]:bg-[var(--brand-soft)]">
              <input type="radio" name="mode" value="deposit" className="mt-0.5 accent-[var(--brand)]" />
              <span className="flex-1">
                <span className="font-medium">Ask for a deposit first</span>
                <span className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-[var(--muted)]">$</span>
                  <input
                    name="depositAmount"
                    inputMode="decimal"
                    placeholder={String(suggestions[0].amount)}
                    className="h-9 w-28 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 font-mono text-sm outline-none focus:border-[var(--brand)]"
                  />
                </span>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  {suggestions.map((s) => `${s.p}% is ${formatMoney(s.amount)}`).join(" · ")}
                </span>
              </span>
            </label>
          </fieldset>

          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="text-[var(--muted)]">Due</span>
            <select
              name="dueDays"
              defaultValue="7"
              className="h-9 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-2 text-sm"
            >
              <option value="0">On receipt</option>
              <option value="7">In 7 days</option>
              <option value="14">In 14 days</option>
              <option value="30">In 30 days</option>
            </select>
          </label>

          <button
            type="submit"
            className="h-11 w-full rounded-[var(--radius)] bg-[var(--brand)] text-sm font-semibold text-white transition hover:opacity-90"
          >
            Create invoice
          </button>

          {!hasPaymentSetup && (
            <p className="text-xs text-[var(--muted)]">
              Tip: add your payment link in{" "}
              <Link href="/settings#getting-paid" className="font-medium text-[var(--brand)] underline-offset-2 hover:underline">
                Settings
              </Link>{" "}
              so the invoice gets a Pay now button.
            </p>
          )}
        </form>
      )}
    </div>
  );
}
