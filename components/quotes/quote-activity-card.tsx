"use client";

import { useState } from "react";
import { Check, Copy, Eye, Mail, MessageSquare, Send } from "lucide-react";

import { markQuoteFollowedUpAction } from "@/app/quote-tracking-actions";
import { track } from "@/lib/analytics";
import { QUOTE_STATUS_LABEL, timeAgo, type QuoteStatus } from "@/lib/quote-status";

type QuoteActivityCardProps = {
  quoteId: string;
  status: QuoteStatus;
  needsFollowUp: boolean;
  shareUrl: string | null;
  sentAt?: string | null;
  firstViewedAt?: string | null;
  lastViewedAt?: string | null;
  viewCount?: number | null;
  acceptedAt?: string | null;
  acceptedName?: string | null;
  followedUpAt?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  projectAddress?: string;
  businessName?: string | null;
};

function phoneHref(phone: string) {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

const HEADLINE: Record<QuoteStatus, string> = {
  accepted: "Accepted",
  viewed: "Your client opened it",
  sent: "Sent, not opened yet",
  draft: "Not sent yet",
  locked: "Locked",
};

export function QuoteActivityCard(props: QuoteActivityCardProps) {
  const {
    quoteId,
    status,
    needsFollowUp,
    shareUrl,
    sentAt,
    firstViewedAt,
    lastViewedAt,
    viewCount,
    acceptedAt,
    acceptedName,
    followedUpAt,
    customerName,
    customerPhone,
    customerEmail,
    projectAddress,
    businessName,
  } = props;
  const [copied, setCopied] = useState(false);
  const [followedUp, setFollowedUp] = useState<string | null>(followedUpAt ?? null);

  const firstName = (customerName ?? "").trim().split(/\s+/)[0] ?? "";
  const message =
    `Hi${firstName ? ` ${firstName}` : ""}, just checking you got the painting quote I sent` +
    `${projectAddress ? ` for ${projectAddress}` : ""}. Happy to answer any questions, or just reply YES and I'll get you booked in.` +
    `${shareUrl ? ` Here it is again: ${shareUrl}` : ""}` +
    `${businessName ? `\n\n${businessName}` : ""}`;

  function recordFollowUp(channel: "text" | "email" | "copy") {
    setFollowedUp(new Date().toISOString());
    track("quote_followup_clicked", { channel, status });
    markQuoteFollowedUpAction(quoteId).catch(() => {});
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = message;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    recordFollowUp("copy");
  }

  const canFollowUp = status === "sent" || status === "viewed";
  const phone = customerPhone ? phoneHref(customerPhone) : "";

  const rows: { icon: React.ReactNode; label: string; when: string }[] = [];
  if (sentAt) rows.push({ icon: <Send className="h-3.5 w-3.5" />, label: "Sent", when: sentAt });
  if (firstViewedAt) rows.push({ icon: <Eye className="h-3.5 w-3.5" />, label: "First opened", when: firstViewedAt });
  if (lastViewedAt && (viewCount ?? 0) > 1) {
    rows.push({ icon: <Eye className="h-3.5 w-3.5" />, label: `Opened ${viewCount} times, last`, when: lastViewedAt });
  }
  if (followedUp) rows.push({ icon: <MessageSquare className="h-3.5 w-3.5" />, label: "You followed up", when: followedUp });
  if (acceptedAt) {
    rows.push({ icon: <Check className="h-3.5 w-3.5" />, label: `Accepted${acceptedName ? ` by ${acceptedName}` : ""}`, when: acceptedAt });
  }

  const accent =
    status === "accepted" ? "var(--ok)" : status === "viewed" ? "#2563EB" : status === "sent" ? "var(--navy-700)" : "var(--muted)";

  return (
    <div
      className="rounded-[var(--radius-lg)] border bg-[var(--surface)] p-5 space-y-4"
      style={{
        borderColor: status === "accepted" ? "var(--ok)" : needsFollowUp ? "var(--amber-500)" : "var(--line)",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: accent }}>
          {QUOTE_STATUS_LABEL[status]}
        </p>
        <p className="text-[15px] font-semibold mt-1">{HEADLINE[status]}</p>
        {status === "draft" && (
          <p className="text-sm text-[var(--muted)] mt-1">
            Copy the link, share it or download the PDF to send it. You&apos;ll see here when your client opens it.
          </p>
        )}
        {status === "sent" && (
          <p className="text-sm text-[var(--muted)] mt-1">
            You&apos;ll see here the moment they open the link. PDFs can&apos;t be tracked, so send the link when you can.
          </p>
        )}
        {status === "accepted" && (
          <p className="text-sm text-[var(--muted)] mt-1">Give them a call to book the work.</p>
        )}
      </div>

      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-[var(--ink-2)]">
                <span className="text-[var(--muted)]">{r.icon}</span>
                {r.label}
              </span>
              <span className="text-[var(--muted)] shrink-0" suppressHydrationWarning>
                {timeAgo(r.when)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canFollowUp && (
        <div className="pt-3 border-t border-[var(--line-2)]">
          <p className="text-sm font-semibold">{needsFollowUp ? "Time to follow up" : "Follow up"}</p>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            {needsFollowUp
              ? "No answer for 2 days. A quick text from you often wins the job."
              : "Send a quick nudge from your own phone."}
          </p>
          <div className="mt-3 grid gap-2">
            {phone && (
              <a
                href={`sms:${phone}?&body=${encodeURIComponent(message)}`}
                onClick={() => recordFollowUp("text")}
                className="flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--radius)] px-4 text-sm font-semibold text-white"
                style={{ background: "var(--navy-700)" }}
              >
                <MessageSquare className="h-4 w-4" /> Text {firstName || "client"}
              </a>
            )}
            {customerEmail && (
              <a
                href={`mailto:${customerEmail}?subject=${encodeURIComponent("Your painting quote")}&body=${encodeURIComponent(message)}`}
                onClick={() => recordFollowUp("email")}
                className="flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--line)] px-4 text-sm font-semibold"
              >
                <Mail className="h-4 w-4" /> Email {firstName || "client"}
              </a>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--radius)] border border-[var(--line)] px-4 text-sm font-semibold"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Message copied" : "Copy follow-up message"}
            </button>
          </div>
          {!phone && !customerEmail && (
            <p className="text-xs text-[var(--muted)] mt-2">
              Add the client&apos;s phone or email on the quote to text or email them in one tap.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
