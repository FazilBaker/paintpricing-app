import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, FileText } from "lucide-react";

import { getViewer } from "@/lib/auth";
import {
  INVOICE_KIND_LABEL,
  INVOICE_STATUS_LABEL,
  balanceDue,
  cents,
  formatInvoiceNumber,
  formatIsoDate,
  formatMoney,
  isOverdue,
  normalizeInvoice,
  todayIso,
} from "@/lib/invoices";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Filter = "open" | "overdue" | "paid" | "all";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const viewer = await getViewer();
  if (!viewer.user) redirect("/login");
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/dashboard");

  const { show } = await searchParams;
  const filter: Filter = show === "overdue" || show === "paid" || show === "all" ? show : "open";

  const { data } = await supabase
    .from("invoices")
    .select("*")
    .eq("user_id", viewer.user.id)
    .order("number", { ascending: false });
  const all = (data ?? []).map((r) => normalizeInvoice(r as Record<string, unknown>));

  const today = todayIso();
  const monthStart = `${today.slice(0, 7)}-01`;
  const openInvoices = all.filter((i) => i.status === "unpaid" || i.status === "partly_paid");
  const owed = cents(openInvoices.reduce((a, i) => a + balanceDue(i), 0));
  const overdueList = openInvoices.filter((i) => isOverdue(i, today));
  const overdue = cents(overdueList.reduce((a, i) => a + balanceDue(i), 0));
  const collectedThisMonth = cents(
    all
      .filter((i) => i.status !== "void")
      .flatMap((i) => i.payments)
      .filter((p) => p.date >= monthStart)
      .reduce((a, p) => a + Number(p.amount ?? 0), 0),
  );

  const shown =
    filter === "open" ? openInvoices
    : filter === "overdue" ? overdueList
    : filter === "paid" ? all.filter((i) => i.status === "paid")
    : all;

  const tabs: { key: Filter; label: string; count: number }[] = [
    { key: "open", label: "Open", count: openInvoices.length },
    { key: "overdue", label: "Overdue", count: overdueList.length },
    { key: "paid", label: "Paid", count: all.filter((i) => i.status === "paid").length },
    { key: "all", label: "All", count: all.length },
  ];

  return (
    <main className="max-w-[1240px] mx-auto px-7 pt-8 pb-20">
      <div className="mb-6">
        <h1 className="text-[28px] font-bold tracking-tight" style={{ letterSpacing: "-0.02em" }}>Invoices</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">Create invoices from an accepted quote. Customers pay you directly.</p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[
          { label: "Owed to you", value: owed, tone: "var(--ink)" },
          { label: "Overdue", value: overdue, tone: overdue > 0 ? "var(--danger)" : "var(--ink)" },
          { label: "Collected this month", value: collectedThisMonth, tone: "var(--ok)" },
        ].map((card) => (
          <div key={card.label} className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5" style={{ boxShadow: "var(--shadow-sm)" }}>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{card.label}</p>
            <p className="mt-2 font-mono text-[26px] font-bold" style={{ color: card.tone, letterSpacing: "-0.02em" }}>
              {formatMoney(card.value)}
            </p>
          </div>
        ))}
      </div>

      <div className="mb-3 flex gap-1.5 overflow-x-auto">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "open" ? "/invoices" : `/invoices?show=${t.key}`}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              filter === t.key ? "bg-[var(--navy-700)] text-white" : "bg-[var(--navy-50)] text-[var(--ink-2)] hover:bg-[var(--brand-soft)]"
            }`}
          >
            {t.label} <span className="opacity-70">{t.count}</span>
          </Link>
        ))}
      </div>

      {shown.length ? (
        <div className="space-y-2">
          {shown.map((inv) => {
            const od = isOverdue(inv, today);
            return (
              <Link
                key={inv.id}
                href={`/invoices/${inv.id}`}
                className="grid items-center gap-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-4 transition-all hover:border-[var(--navy-500)] hover:shadow-[var(--shadow)]"
                style={{ gridTemplateColumns: "auto minmax(0,1fr) auto auto auto" }}
              >
                <FileText className="h-5 w-5 text-[var(--muted)]" />
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold">
                    {inv.client.name || "Customer"}{" "}
                    <span className="font-mono text-xs font-normal text-[var(--muted)]">{formatInvoiceNumber(inv.number)}</span>
                  </p>
                  <p className="mt-0.5 truncate text-sm text-[var(--muted)]">
                    {INVOICE_KIND_LABEL[inv.kind]} · issued {formatIsoDate(inv.issueDate)}
                    {inv.dueDate && (inv.status === "unpaid" || inv.status === "partly_paid")
                      ? inv.dueDate <= inv.issueDate ? " · due on receipt" : ` · due ${formatIsoDate(inv.dueDate)}`
                      : ""}
                  </p>
                </div>
                <span className={`pp-status pp-status-${od ? "overdue" : inv.status} hidden sm:inline-flex`}>
                  {od ? "Overdue" : INVOICE_STATUS_LABEL[inv.status]}
                </span>
                <span className="min-w-[90px] text-right font-mono text-[17px] font-semibold">
                  {formatMoney(inv.status === "paid" || inv.status === "void" ? inv.amount : balanceDue(inv))}
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--muted-2)]" />
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[var(--radius-lg)] border border-dashed border-[var(--line)] p-10 text-center">
          <p className="font-semibold">{all.length ? "Nothing here" : "No invoices yet"}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]">
            {all.length
              ? "Try another tab."
              : "Open a quote your customer has accepted and tap Create invoice. Ask for a deposit first, or invoice the full amount."}
          </p>
          {!all.length && (
            <Link href="/dashboard" className="mt-4 inline-block text-sm font-semibold text-[var(--brand)] hover:underline">
              Go to your quotes
            </Link>
          )}
        </div>
      )}
    </main>
  );
}
