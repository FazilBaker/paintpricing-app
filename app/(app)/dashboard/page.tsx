import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, MessageSquare, Plus } from "lucide-react";

import {
  getViewer,
  hasConfiguredRates,
  hasPaidAccess,
  quotesRemaining,
} from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBuilderDraft } from "@/lib/builder-draft-server";
import { formatCurrency, formatDate } from "@/lib/utils";
import { TrackedLink } from "@/components/analytics/tracked-link";
import { Button } from "@/components/ui/button";
import { EnableAlerts } from "@/components/pwa/enable-alerts";
import { CalcHandoffRedirect } from "@/components/quotes/calc-handoff-redirect";
import { vapidPublicKey } from "@/lib/web-push";
import {
  FOLLOW_UP_AFTER_DAYS,
  getQuoteStatus,
  needsFollowUp,
  QUOTE_STATUS_LABEL,
  statusDetail,
  timeAgo,
} from "@/lib/quote-status";


export default async function DashboardPage() {
  const viewer = await getViewer();

  if (!viewer.user) redirect("/login");
  if (!hasConfiguredRates(viewer.profile)) redirect("/onboarding");

  const supabase = await createSupabaseServerClient();
  const { data: quotes } = supabase
    ? await supabase
        .from("quotes")
        // "*" so the list keeps working whether or not the tracking columns exist yet.
        .select("*")
        .eq("user_id", viewer.user.id)
        .eq("is_latest", true)
        .order("created_at", { ascending: false })
    : { data: null };

  // Invoices hang off whichever version was current when they were made. Roll them up to the job
  // (root quote id) so the latest version in the list shows Invoiced or Paid.
  const [{ data: familyRows }, { data: invoiceRows }] = supabase
    ? await Promise.all([
        supabase.from("quotes").select("id, parent_quote_id").eq("user_id", viewer.user.id),
        supabase.from("invoices").select("quote_id, amount_paid").eq("user_id", viewer.user.id).neq("status", "void"),
      ])
    : [{ data: null }, { data: null }];
  const rootOf = new Map<string, string>();
  for (const r of familyRows ?? []) rootOf.set(String(r.id), String(r.parent_quote_id ?? r.id));
  const paidByRoot = new Map<string, number>();
  for (const inv of invoiceRows ?? []) {
    if (!inv.quote_id) continue;
    const root = rootOf.get(String(inv.quote_id)) ?? String(inv.quote_id);
    paidByRoot.set(root, (paidByRoot.get(root) ?? 0) + Number(inv.amount_paid ?? 0));
  }
  function billingState(q: { id: string; parent_quote_id?: string | null; total?: number | string | null }) {
    const paid = paidByRoot.get(String(q.parent_quote_id ?? q.id));
    if (paid === undefined) return null;
    return paid >= Number(q.total ?? 0) - 0.01 ? ("paid" as const) : ("invoiced" as const);
  }

  const now = new Date();
  const followUps = (quotes ?? []).filter((q) => needsFollowUp(q, now));

  // Work that never reached a client: the job still in the builder, and quotes saved but not sent.
  // Painters were pricing whole houses and stopping one step short, so this goes at the top.
  const builderDraft = await getBuilderDraft(viewer.user.id);
  const unsent = (quotes ?? []).filter((q) => {
    const st = getQuoteStatus(q);
    return st === "locked" || st === "draft";
  });
  const unsentTotal = unsent.reduce((sum, q) => sum + Number(q.total ?? 0), 0);

  // The money view: what's out waiting on a decision, and what was won this month.
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let waitingTotal = 0;
  let waitingCount = 0;
  let wonTotal = 0;
  let wonCount = 0;
  let wonAfterFollowUp = 0;
  for (const q of quotes ?? []) {
    const st = getQuoteStatus(q);
    if (st === "sent" || st === "viewed") {
      waitingTotal += Number(q.total ?? 0);
      waitingCount += 1;
    }
    if (st === "accepted" && q.accepted_at && new Date(q.accepted_at).getTime() >= monthStart) {
      wonTotal += Number(q.total ?? 0);
      wonCount += 1;
      if (q.followed_up_at && new Date(q.followed_up_at).getTime() < new Date(q.accepted_at).getTime()) wonAfterFollowUp += 1;
    }
  }
  const showMoney = waitingCount > 0 || wonCount > 0;

  const isPaid = hasPaidAccess(viewer.profile);
  const remaining = quotesRemaining(viewer.profile);

  return (
    <main className="max-w-[1240px] mx-auto px-7 pt-8 pb-20">
      {/* Header */}
      <div className="flex items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold tracking-tight" style={{ letterSpacing: "-0.02em" }}>Your quotes</h1>
          <p className="text-sm text-[var(--muted)] mt-1">{quotes?.length ?? 0} total · tap a quote to open</p>
        </div>
        <Button asChild className="shrink-0">
          <Link href="/quotes/new">
            <Plus className="h-4 w-4" />
            New quote
          </Link>
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        {/* Quote list */}
        <div className="space-y-2">
          <CalcHandoffRedirect />
          {(quotes?.length ?? 0) > 0 && <EnableAlerts publicKey={vapidPublicKey()} />}

          {showMoney && (
            <div className="grid grid-cols-2 gap-2 mb-4">
              <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Waiting on clients</p>
                <p className="font-mono text-[22px] font-semibold mt-1">{formatCurrency(waitingTotal)}</p>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  {waitingCount} quote{waitingCount === 1 ? "" : "s"} out for a decision
                </p>
              </div>
              <div className="rounded-[var(--radius-lg)] border bg-[var(--surface)] p-4" style={{ borderColor: wonCount ? "var(--ok)" : "var(--line)" }}>
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: wonCount ? "var(--ok)" : "var(--muted)" }}>
                  Won this month
                </p>
                <p className="font-mono text-[22px] font-semibold mt-1">{formatCurrency(wonTotal)}</p>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  {wonCount
                    ? `${wonCount} accepted${wonAfterFollowUp ? `, ${wonAfterFollowUp} after a follow-up` : ""}`
                    : "Accepted quotes show up here"}
                </p>
              </div>
            </div>
          )}

          {builderDraft && (
            <div
              className="flex flex-col gap-3 rounded-[var(--radius-lg)] border p-4 sm:flex-row sm:items-center sm:justify-between"
              style={{ background: "var(--amber-50)", borderColor: "var(--amber-400)" }}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--amber-600)" }}>
                  Unfinished quote
                </p>
                <p className="text-[15px] font-semibold mt-0.5 truncate">
                  {builderDraft.client.customerName?.trim() || "No client name yet"}
                  {builderDraft.total > 0 ? ` · ${formatCurrency(builderDraft.total)}` : ""}
                </p>
                <p className="text-sm text-[var(--ink-2)] mt-0.5">
                  {builderDraft.items.length} item{builderDraft.items.length === 1 ? "" : "s"} priced, never sent. Last edited {timeAgo(builderDraft.at, now)}.
                </p>
              </div>
              <Button asChild className="shrink-0" style={{ background: "var(--amber-500)", color: "#3B2300", fontWeight: 600 }}>
                <TrackedLink href="/quotes/new" event="draft_card_clicked" eventProps={{ items: builderDraft.items.length }}>
                  Finish and send
                </TrackedLink>
              </Button>
            </div>
          )}

          {unsent.length > 0 && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-4">
              <p className="text-sm font-semibold">
                {unsent.length === 1
                  ? `1 quote saved but not sent (${formatCurrency(unsentTotal)})`
                  : `${unsent.length} quotes saved but not sent (${formatCurrency(unsentTotal)})`}
              </p>
              <p className="text-sm text-[var(--muted)] mt-0.5">
                A quote only wins work once the client has it. Open one and send the link.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {unsent.slice(0, 3).map((q) => (
                  <Link
                    key={q.id}
                    href={`/quotes/${q.id}`}
                    className="text-sm font-medium text-[var(--brand)] hover:underline"
                  >
                    {(q.client_name as string | null)?.trim() || "Untitled"} · {formatCurrency(Number(q.total ?? 0))}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Quotes nobody has answered, oldest touch first. Follow-ups go from the painter's own phone. */}
          {followUps.length > 0 && (
            <div
              className="rounded-[var(--radius-lg)] border p-4 mb-4"
              style={{ borderColor: "var(--amber-500)", background: "var(--amber-50)" }}
            >
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4" style={{ color: "var(--amber-600)" }} />
                <p className="font-semibold text-[15px]">
                  {followUps.length} quote{followUps.length === 1 ? " needs" : "s need"} a follow-up
                </p>
              </div>
              <p className="text-sm text-[var(--muted)] mt-1">
                No answer for {FOLLOW_UP_AFTER_DAYS}+ days. Open one and tap Text to nudge them from your phone.
              </p>
              <div className="mt-3 space-y-1.5">
                {followUps.map((q) => (
                  <Link
                    key={q.id}
                    href={`/quotes/${q.id}`}
                    className="flex items-center justify-between gap-3 rounded-[var(--radius)] bg-white px-3 py-2 text-sm border border-[var(--line)] hover:border-[var(--amber-500)]"
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-semibold">{q.client_name || "Untitled quote"}</span>
                      <span className="text-[var(--muted)]"> · {statusDetail(q, now) ?? `Sent ${timeAgo(q.sent_at ?? q.created_at, now)}`}</span>
                    </span>
                    <span className="font-mono font-semibold shrink-0">{formatCurrency(Number(q.total))}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {quotes?.length ? (
            quotes.map((quote) => {
              const status = getQuoteStatus(quote);
              const detail = statusDetail(quote, now);
              const billing = billingState(quote);
              return (
                <Link
                  key={quote.id}
                  href={`/quotes/${quote.id}`}
                  className="grid items-center gap-4 p-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] transition-all hover:border-[var(--navy-500)] hover:shadow-[var(--shadow)] active:scale-[0.99] text-left"
                  style={{ gridTemplateColumns: "auto minmax(0,1fr) auto auto auto" }}
                >
                  <span className={`pp-dot pp-dot-${billing ?? status}`} />
                  <div className="min-w-0">
                    <p className="font-semibold text-[15px] truncate">{quote.client_name || "Untitled quote"}</p>
                    <p className="text-sm text-[var(--muted)] mt-0.5 truncate">
                      {quote.project_address} · {formatDate(quote.created_at)}
                    </p>
                    {detail && (
                      <p
                        className="text-xs font-medium mt-1 truncate"
                        style={{ color: status === "accepted" ? "var(--ok)" : status === "viewed" ? "#1D4ED8" : "var(--muted)" }}
                      >
                        {detail}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-[var(--muted)] uppercase tracking-wider font-semibold shrink-0 hidden sm:block">
                    {billing === "paid" ? "Paid" : billing === "invoiced" ? "Invoiced" : QUOTE_STATUS_LABEL[status]}
                  </span>
                  <span className="font-mono text-[17px] font-semibold shrink-0" style={{ letterSpacing: "-0.01em", minWidth: 80, textAlign: "right" }}>
                    {formatCurrency(Number(quote.total))}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--muted-2)] shrink-0" />
                </Link>
              );
            })
          ) : (
            /* Empty state */
            <div
              className="relative rounded-[var(--radius-2xl)] border border-[var(--line)] bg-[var(--surface)] p-10 overflow-hidden"
            >
              <div
                className="absolute top-0 right-0 bottom-0 w-[45%]"
                style={{
                  background: "linear-gradient(135deg, var(--navy-700), var(--navy-800))",
                  clipPath: "polygon(20% 0, 100% 0, 100% 100%, 0 100%)",
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent 0 10px, rgba(255,255,255,0.04) 10px 11px)" }}
                />
                <div className="absolute top-8 right-8 flex flex-col gap-2">
                  {["var(--amber-500)", "var(--amber-400)", "#C0D4E6", "#8FAAC7", "#4B6A8B"].map((c, i) => (
                    <div
                      key={i}
                      style={{ width: 100, height: 16, background: c, borderRadius: 3, transform: `translateX(${i * -6}px)`, boxShadow: "0 2px 8px rgba(0,0,0,0.2)" }}
                    />
                  ))}
                </div>
              </div>
              <div className="relative max-w-sm">
                <span
                  className="inline-block px-2.5 py-1 rounded-full text-xs font-semibold mb-4"
                  style={{ background: "var(--amber-50)", color: "var(--amber-600)" }}
                >
                  GET STARTED
                </span>
                <h2 className="text-3xl font-bold mb-3" style={{ letterSpacing: "-0.02em", lineHeight: 1.1 }}>
                  Your first quote in 60 seconds.
                </h2>
                <p className="text-base text-[var(--muted)] leading-relaxed mb-6">
                  Tap a room, enter a few numbers, hit save. We&apos;ll turn it into a branded PDF you can send from the job site.
                </p>
                <Button asChild size="lg" style={{ background: "var(--amber-500)", color: "#3B2300", fontWeight: 600 }}>
                  <Link href="/quotes/new">
                    <Plus className="h-4 w-4" /> Build your first quote
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Sidebar — account card */}
        <div className="hidden lg:block">
          <div className="sticky top-24">
            <div
              className="rounded-[var(--radius-lg)] p-5 relative overflow-hidden"
              style={{ background: "var(--navy-700)", color: "white", border: "none" }}
            >
              <div
                className="absolute top-[-20px] right-[-20px] w-28 h-28 rounded-full opacity-15"
                style={{ background: "var(--amber-500)" }}
              />
              <div className="relative">
                <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--amber-400)", letterSpacing: "0.08em" }}>
                  {isPaid ? "PAID PLAN" : "FREE PLAN"}
                </p>
                {isPaid ? (
                  <>
                    <p className="text-[15px] font-semibold mt-2.5">Unlimited quotes</p>
                    <p className="text-sm mt-1 opacity-70 capitalize">{viewer.profile?.billingCycle} plan · active</p>
                  </>
                ) : (
                  <>
                    <p className="text-[15px] font-semibold mt-2.5">{remaining} free unlock{remaining === 1 ? "" : "s"}</p>
                    <p className="text-sm mt-1 opacity-70">Upgrade for unlimited quotes</p>
                    <Button
                      asChild
                      className="mt-4 text-sm font-semibold"
                      style={{ background: "var(--amber-500)", color: "#3B2300" }}
                      size="sm"
                    >
                      <TrackedLink
                        event="upgrade_clicked"
                        eventProps={{ placement: "sidebar_card", free_unlocks_left: remaining }}
                        href="/billing"
                      >
                        See plans →
                      </TrackedLink>
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile account status bar */}
      {!isPaid && (
        <div className="lg:hidden fixed bottom-20 left-4 right-4 z-40">
          <div
            className="flex items-center justify-between rounded-[var(--radius-lg)] px-4 py-3"
            style={{ background: "var(--navy-900)", color: "white", boxShadow: "var(--shadow-lg)" }}
          >
            <span className="text-sm">
              <span style={{ color: "var(--amber-400)", fontWeight: 600 }}>{remaining}</span>{" "}
              free unlock{remaining === 1 ? "" : "s"} left
            </span>
            <TrackedLink
              event="upgrade_clicked"
              eventProps={{ placement: "mobile_bar", free_unlocks_left: remaining }}
              href="/billing"
              className="text-xs font-semibold px-3 py-1.5 rounded-md"
              style={{ background: "var(--amber-500)", color: "#3B2300" }}
            >
              Upgrade
            </TrackedLink>
          </div>
        </div>
      )}
    </main>
  );
}
