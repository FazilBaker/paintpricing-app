"use client";

import { useEffect, useRef } from "react";
import { FileText, Link2 } from "lucide-react";

import { track } from "@/lib/analytics";
import type { ProfileRecord, QuoteClientInfo, QuoteItem } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

type QuotePreviewProps = {
  profile: ProfileRecord;
  client: QuoteClientInfo;
  items: QuoteItem[];
  grandTotal: number;
  /** "sidebar" sits under the desktop summary, "inline" sits in the mobile item list. */
  placement: "sidebar" | "inline";
};

const MAX_LINES = 5;

/**
 * A live, miniature copy of the branded PDF the client will receive.
 *
 * Painters were adding rooms, reading the total and leaving without saving: the builder
 * gave them the number for free and never showed what saving actually gets them. This
 * puts the finished quote in front of them the moment the first item lands, so the
 * paid value (a branded document they can send) is visible while they still care.
 *
 * It mirrors quote-pdf-document.tsx at a glance level only: header, prepared-for,
 * scope lines and the grand total. It is not a PDF and is watermarked so it cannot
 * stand in for one.
 */
export function QuotePreview({ profile, client, items, grandTotal, placement }: QuotePreviewProps) {
  const tracked = useRef(false);

  // Fire once per builder session, the first time the preview is actually shown. Both
  // placements are mounted and CSS hides one at the lg breakpoint (1024px), so only the
  // copy that is on screen reports.
  useEffect(() => {
    if (tracked.current || items.length === 0) return;
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    if ((placement === "sidebar") !== isDesktop) return;
    tracked.current = true;
    track("quote_preview_shown", { placement, item_count: items.length });
  }, [items.length, placement]);

  if (items.length === 0) return null;

  const businessName = profile.businessName?.trim();
  const contact = [profile.phone, profile.businessEmail].filter(Boolean).join(" · ");
  const shown = items.slice(0, MAX_LINES);
  const hidden = items.length - shown.length;
  // The PDF itemises setup, supplies, minimum charge, discount and tax under the lines.
  // The preview folds whatever separates the line items from the total into one row, so
  // the numbers on the mini quote always add up.
  const itemsTotal = items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const adjustments = Math.round((grandTotal - itemsTotal) * 100) / 100;

  return (
    <div className={placement === "inline" ? "lg:hidden" : undefined}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          What your client gets
        </span>
        <span className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
          <span className="flex items-center gap-1">
            <FileText className="h-3 w-3" aria-hidden="true" /> PDF
          </span>
          <span className="flex items-center gap-1">
            <Link2 className="h-3 w-3" aria-hidden="true" /> Link
          </span>
        </span>
      </div>

      <div
        className="relative overflow-hidden rounded-[var(--radius)] border border-[var(--line)] bg-white select-none"
        style={{ boxShadow: "var(--shadow-sm)" }}
        aria-label="Preview of the quote document your client will receive"
      >
        {/* Accent bar, as on the PDF */}
        <div style={{ height: 4, background: "#1E3A5F" }} />

        <div className="px-4 pt-3 pb-4" style={{ color: "#1A1A2E" }}>
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              {profile.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.logoUrl}
                  alt=""
                  className="h-8 w-8 shrink-0 rounded object-contain"
                />
              ) : null}
              <div className="min-w-0">
                <p
                  className="truncate text-[13px] font-bold leading-tight"
                  style={{ color: businessName ? "#1E3A5F" : "#94A3B8" }}
                >
                  {businessName || "Your Business Name"}
                </p>
                {contact ? (
                  <p className="truncate text-[9px]" style={{ color: "#64748B" }}>
                    {contact}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p
                className="text-[12px] font-bold uppercase leading-tight"
                style={{ color: "#1E3A5F", letterSpacing: "0.08em" }}
              >
                {client.quoteTitle || "Estimate"}
              </p>
              {client.customerName ? (
                <p className="text-[9px]" style={{ color: "#64748B" }}>
                  For {client.customerName}
                </p>
              ) : null}
            </div>
          </div>

          {client.projectAddress ? (
            <p className="mt-2 truncate text-[9px]" style={{ color: "#64748B" }}>
              {client.projectAddress}
            </p>
          ) : null}

          {/* Scope of work */}
          <div className="mt-3 rounded-sm" style={{ border: "1px solid #E2E8F0" }}>
            <div
              className="flex justify-between px-2 py-1 text-[8px] font-semibold uppercase"
              style={{ background: "#E8EEF6", color: "#1E3A5F", letterSpacing: "0.06em" }}
            >
              <span>Description</span>
              <span>Amount</span>
            </div>
            {shown.map((item, i) => (
              <div
                key={item.id}
                className="flex justify-between gap-2 px-2 py-1 text-[10px]"
                style={{ borderTop: i === 0 ? undefined : "1px solid #F1F5F9" }}
              >
                <span className="truncate">{item.name || `Item ${i + 1}`}</span>
                <span className="shrink-0 font-mono">{formatCurrency(item.price)}</span>
              </div>
            ))}
            {hidden > 0 ? (
              <div className="px-2 py-1 text-[9px]" style={{ color: "#64748B", borderTop: "1px solid #F1F5F9" }}>
                + {hidden} more item{hidden === 1 ? "" : "s"}
              </div>
            ) : null}
          </div>

          {Math.abs(adjustments) >= 1 ? (
            <div className="mt-2 flex justify-between gap-2 px-2 text-[9px]" style={{ color: "#64748B" }}>
              <span>{adjustments > 0 ? "Setup, supplies and tax" : "Discount and adjustments"}</span>
              <span className="shrink-0 font-mono">
                {adjustments > 0 ? "" : "-"}
                {formatCurrency(Math.abs(adjustments))}
              </span>
            </div>
          ) : null}

          {/* Total */}
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[10px] font-semibold" style={{ color: "#1E3A5F" }}>
              Total
            </span>
            <span className="font-mono text-[14px] font-bold" style={{ color: "#1E3A5F" }}>
              {formatCurrency(grandTotal)}
            </span>
          </div>
        </div>

        {/* Watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <span
            className="text-[34px] font-black uppercase"
            style={{ color: "rgba(30, 58, 95, 0.07)", transform: "rotate(-24deg)", letterSpacing: "0.2em" }}
          >
            Preview
          </span>
        </div>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
        Save the quote to send this to {client.customerName || "your client"} as a branded PDF or a link.
        {businessName ? null : " Add your business name and logo in Settings so it carries your brand."}
      </p>
    </div>
  );
}
