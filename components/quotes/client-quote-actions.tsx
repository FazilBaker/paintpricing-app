"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Mail, MessageSquare, Phone } from "lucide-react";

import { acceptQuoteAction, recordQuotePreviewAction, recordQuoteViewAction } from "@/app/quote-tracking-actions";
import { track } from "@/lib/analytics";
import { formatCurrency, formatDate } from "@/lib/utils";

type ClientQuoteActionsProps = {
  token: string;
  businessName: string;
  phone?: string | null;
  email?: string | null;
  customerName?: string;
  total: number;
  canAccept: boolean;
  /** Why accepting is off, shown instead of the button. */
  cannotAcceptReason?: string | null;
  acceptedAt?: string | null;
  acceptedName?: string | null;
  /** The painter opened their own link with ?preview=1: nothing is recorded or accepted. */
  preview?: boolean;
};

/** tel: and sms: want digits only (plus a leading +). */
function phoneHref(phone: string) {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

export function ClientQuoteActions({
  token,
  businessName,
  phone,
  email,
  customerName,
  total,
  canAccept,
  cannotAcceptReason,
  acceptedAt: initialAcceptedAt,
  acceptedName: initialAcceptedName,
  preview = false,
}: ClientQuoteActionsProps) {
  const [name, setName] = useState(customerName ?? "");
  const [acceptedAt, setAcceptedAt] = useState(initialAcceptedAt ?? null);
  const [acceptedName, setAcceptedName] = useState(initialAcceptedName ?? null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const recorded = useRef(false);

  // Record the open from a real browser only. Link previews in Messages and WhatsApp fetch the
  // page without running JavaScript, so they never mark a quote as viewed.
  useEffect(() => {
    if (recorded.current) return;
    recorded.current = true;
    if (preview) {
      track("preview_opened");
      recordQuotePreviewAction(token).catch(() => {});
    } else {
      recordQuoteViewAction(token).catch(() => {});
    }
  }, [token, preview]);

  const cleanPhone = phone ? phoneHref(phone) : "";
  const who = businessName || "your painter";
  const smsBody = encodeURIComponent(`Hi, it's ${customerName || "me"} about my painting quote.`);

  function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (preview) {
      setNotice("This is your preview, so nothing was accepted. When your client taps this, the quote is marked Accepted and you get an alert.");
      return;
    }
    startTransition(async () => {
      const result = await acceptQuoteAction(token, name);
      if (result.ok) {
        track("quote_accepted", { total });
        setAcceptedAt(result.acceptedAt);
        setAcceptedName(result.name);
      } else {
        setError(result.error);
      }
    });
  }

  const hasContact = Boolean(cleanPhone || email);

  return (
    <section className="mb-8 space-y-4">
      {/* Accept */}
      {acceptedAt ? (
        <div
          className="flex items-start gap-3 rounded-[var(--radius-lg)] border p-5"
          style={{ borderColor: "var(--ok)", background: "#ECFDF5" }}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--ok)", color: "white" }}>
            <Check className="h-5 w-5" strokeWidth={2.5} />
          </div>
          <div>
            <p className="font-semibold text-[var(--foreground)]">
              Quote accepted{acceptedName ? ` by ${acceptedName}` : ""}
            </p>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              {formatDate(acceptedAt)}. {who} has been notified in their app and will be in touch to book the work.
            </p>
          </div>
        </div>
      ) : canAccept ? (
        <form
          onSubmit={handleAccept}
          className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          <p className="font-semibold text-[var(--foreground)]">Happy with this quote?</p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Type your name and tap Accept to let {who} know you&apos;d like to go ahead at{" "}
            {formatCurrency(total)}.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your full name"
              autoComplete="name"
              maxLength={100}
              className="min-h-[44px] flex-1 rounded-[var(--radius)] border border-[var(--line)] bg-white px-3 text-[15px] outline-none focus:border-[var(--brand)]"
              aria-label="Your full name"
            />
            <button
              type="submit"
              disabled={isPending}
              className="min-h-[44px] rounded-[var(--radius)] px-5 text-[15px] font-semibold text-white transition disabled:opacity-60"
              style={{ background: "var(--brand)" }}
            >
              {isPending ? "Accepting..." : "Accept quote"}
            </button>
          </div>
          {error && <p className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
          {notice && (
            <p className="mt-2 rounded-[var(--radius)] px-3 py-2 text-sm" style={{ background: "var(--navy-50)", color: "var(--navy-700)" }}>
              {notice}
            </p>
          )}
          <p className="mt-3 text-xs text-[var(--muted)]">
            Accepting tells {who} you want to go ahead. Nothing is charged here.
          </p>
        </form>
      ) : cannotAcceptReason ? (
        <p className="rounded-[var(--radius)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">
          {cannotAcceptReason}
        </p>
      ) : null}

      {/* Contact */}
      {hasContact && (
        <div className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="font-semibold text-[var(--foreground)]">Questions about this quote?</p>
          <p className="mt-1 text-sm text-[var(--muted)]">Reach {who} directly.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {cleanPhone && (
              <a
                href={`tel:${cleanPhone}`}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--line)] px-4 text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[var(--brand-soft)]"
              >
                <Phone className="h-4 w-4" /> Call
              </a>
            )}
            {cleanPhone && (
              <a
                href={`sms:${cleanPhone}?&body=${smsBody}`}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--line)] px-4 text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[var(--brand-soft)]"
              >
                <MessageSquare className="h-4 w-4" /> Text
              </a>
            )}
            {email && (
              <a
                href={`mailto:${email}?subject=${encodeURIComponent("About my painting quote")}`}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--line)] px-4 text-[15px] font-semibold text-[var(--foreground)] transition hover:bg-[var(--brand-soft)]"
              >
                <Mail className="h-4 w-4" /> Email
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
