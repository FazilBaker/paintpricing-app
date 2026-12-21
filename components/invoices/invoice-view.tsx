import { CheckCircle2, CreditCard, ExternalLink } from "lucide-react";

import {
  INVOICE_KIND_LABEL,
  balanceDue,
  formatInvoiceNumber,
  formatIsoDate,
  formatMoney,
  isOverdue,
  paymentHref,
  paymentProvider,
  type InvoiceRecord,
} from "@/lib/invoices";

/**
 * The invoice as the customer sees it. Used on the public /i/ page and as the painter's preview.
 * The Pay now button opens the painter's OWN payment link; PaintPricing never sees the money.
 */
export function InvoiceView({
  invoice,
  paymentLink,
  paymentInstructions,
  preview = false,
}: {
  invoice: InvoiceRecord;
  paymentLink: string | null;
  paymentInstructions: string | null;
  preview?: boolean;
}) {
  const b = invoice.branding;
  const due = balanceDue(invoice);
  const overdue = isOverdue(invoice);
  const href = paymentHref(paymentLink, due);
  const provider = paymentProvider(paymentLink);
  const isPaid = invoice.status === "paid";
  const isVoid = invoice.status === "void";

  return (
    <div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
      <div className="h-2 w-full bg-[var(--brand)]" />
      <div className="px-5 py-6 sm:px-8">
        {/* Header */}
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {b.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.logoUrl} alt={b.businessName} className="mb-3 h-12 w-auto object-contain" />
            )}
            <p className="text-lg font-bold">{b.businessName}</p>
            <div className="mt-1 space-y-0.5 text-sm text-[var(--muted)]">
              {b.phone && <p>{b.phone}</p>}
              {b.businessEmail && <p>{b.businessEmail}</p>}
              {b.website && <p>{b.website}</p>}
              {b.licenseNumber && <p>License: {b.licenseNumber}</p>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--brand)]">
              {INVOICE_KIND_LABEL[invoice.kind]}
            </p>
            <p className="mt-1 font-mono text-lg font-bold">{formatInvoiceNumber(invoice.number)}</p>
            <p className="mt-2 text-sm text-[var(--muted)]">Issued {formatIsoDate(invoice.issueDate)}</p>
            {invoice.dueDate && !isPaid && !isVoid && (
              <p className={`text-sm ${overdue ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                {invoice.dueDate <= invoice.issueDate ? "Due on receipt" : `Due ${formatIsoDate(invoice.dueDate)}`}
              </p>
            )}
          </div>
        </header>

        {/* Status banners */}
        {isVoid && (
          <div className="mb-6 rounded-[var(--radius)] bg-[var(--navy-50)] px-4 py-3 text-sm font-medium text-[var(--muted)]">
            This invoice has been cancelled. Nothing is owed on it.
          </div>
        )}
        {isPaid && (
          <div className="mb-6 flex items-center gap-2.5 rounded-[var(--radius)] bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
            Paid in full{invoice.paidAt ? ` on ${formatIsoDate(invoice.paidAt)}` : ""}. Thank you!
          </div>
        )}

        {/* Bill to */}
        <div className="mb-6 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Bill to</p>
            <p className="font-semibold">{invoice.client.name || "Customer"}</p>
            {invoice.client.address && <p className="text-sm text-[var(--muted)]">{invoice.client.address}</p>}
            {invoice.client.email && <p className="text-sm text-[var(--muted)]">{invoice.client.email}</p>}
            {invoice.client.phone && <p className="text-sm text-[var(--muted)]">{invoice.client.phone}</p>}
          </div>
          {invoice.title && (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Project</p>
              <p className="font-semibold">{invoice.title}</p>
            </div>
          )}
        </div>

        {/* Lines */}
        <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--line)]">
          {invoice.lines.map((line, i) => (
            <div
              key={i}
              className={`flex items-start justify-between gap-4 px-4 py-3 text-sm ${i < invoice.lines.length - 1 ? "border-b border-[var(--line)]" : ""}`}
            >
              <span className={line.amount < 0 ? "text-[var(--muted)]" : ""}>{line.label}</span>
              <span className="shrink-0 font-mono">
                {line.amount < 0 ? `-${formatMoney(-line.amount)}` : formatMoney(line.amount)}
              </span>
            </div>
          ))}
          <div className="space-y-1.5 border-t border-[var(--line)] bg-[var(--brand-soft)] px-4 py-3">
            <div className="flex justify-between text-sm">
              <span className="font-semibold">Invoice total</span>
              <span className="font-mono font-semibold">{formatMoney(invoice.amount)}</span>
            </div>
            {invoice.amountPaid > 0 && (
              <div className="flex justify-between text-sm text-green-700">
                <span>Paid</span>
                <span className="font-mono">-{formatMoney(invoice.amountPaid)}</span>
              </div>
            )}
            {!isVoid && (
              <div className="flex items-baseline justify-between pt-1">
                <span className="font-semibold text-[var(--brand)]">Amount due</span>
                <span className="font-mono text-2xl font-bold text-[var(--brand)]">{formatMoney(due)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Pay */}
        {!isPaid && !isVoid && due > 0 && (href || paymentInstructions) && (
          <section className="mt-6 rounded-[var(--radius-lg)] border-2 border-[var(--brand)] p-5">
            <p className="text-base font-bold">How to pay</p>
            {href && (
              <a
                href={preview ? undefined : href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                aria-disabled={preview}
                className={`mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--brand)] text-base font-semibold text-white transition hover:opacity-90 ${preview ? "pointer-events-none opacity-80" : ""}`}
              >
                <CreditCard className="h-5 w-5" />
                Pay {formatMoney(due)} now{provider ? ` with ${provider}` : ""}
                <ExternalLink className="h-4 w-4 opacity-70" />
              </a>
            )}
            {href && (
              <p className="mt-2 text-center text-xs text-[var(--muted)]">
                Opens {b.businessName || "the painter"}&rsquo;s secure payment page. Payment goes directly to them.
              </p>
            )}
            {paymentInstructions && (
              <div className={href ? "mt-4 border-t border-[var(--line)] pt-4" : "mt-3"}>
                {href && <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Other ways to pay</p>}
                <p className="whitespace-pre-line text-sm">{paymentInstructions}</p>
              </div>
            )}
            <p className="mt-3 text-xs text-[var(--muted)]">
              Please include {formatInvoiceNumber(invoice.number)} with your payment.
            </p>
          </section>
        )}

        {invoice.notes && (
          <section className="mt-6">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Notes</p>
            <p className="whitespace-pre-line text-sm">{invoice.notes}</p>
          </section>
        )}

        {invoice.payments.length > 0 && (
          <section className="mt-6">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Payments received</p>
            <ul className="space-y-1 text-sm">
              {invoice.payments.map((p, i) => (
                <li key={i} className="flex justify-between">
                  <span className="text-[var(--muted)]">
                    {formatIsoDate(p.date)} · {p.method}
                  </span>
                  <span className="font-mono">{formatMoney(p.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
