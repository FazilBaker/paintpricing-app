import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { InvoiceView } from "@/components/invoices/invoice-view";
import { formatInvoiceNumber, normalizeInvoice } from "@/lib/invoices";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";

export const revalidate = 0;

export const metadata: Metadata = {
  title: "Invoice",
  robots: { index: false, follow: false },
};

/** Public invoice page. No login: the unguessable share token is the credential. */
export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-z0-9]{6,32}$/.test(token)) notFound();

  const admin = createSupabaseAdminClient();
  if (!admin) notFound();

  const { data } = await admin.from("invoices").select("*").eq("share_token", token).maybeSingle();
  if (!data) notFound();
  const invoice = normalizeInvoice(data as Record<string, unknown>);

  const { data: profile } = await admin
    .from("profiles")
    .select("payment_link, payment_instructions")
    .eq("id", invoice.userId)
    .maybeSingle();

  // Record the first customer view (not the painter's own).
  if (!invoice.viewedAt) {
    let isOwner = false;
    try {
      const own = await createSupabaseServerClient();
      const { data: auth } = own ? await own.auth.getUser() : { data: { user: null } };
      isOwner = auth.user?.id === invoice.userId;
    } catch {
      isOwner = false;
    }
    if (!isOwner) {
      const now = new Date().toISOString();
      await admin
        .from("invoices")
        .update({ viewed_at: now, sent_at: invoice.sentAt ?? now })
        .eq("id", invoice.id)
        .is("viewed_at", null);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--background)]">
      <div className="mx-auto max-w-[720px] px-4 py-8 sm:px-6">
        <InvoiceView
          invoice={invoice}
          paymentLink={(profile?.payment_link as string | null) ?? null}
          paymentInstructions={(profile?.payment_instructions as string | null) ?? null}
        />
        <div className="mt-4 flex items-center justify-between text-xs text-[var(--muted)]">
          <a href={`/i/${token}/pdf`} className="font-medium text-[var(--brand)] hover:underline">
            Download {formatInvoiceNumber(invoice.number)} as PDF
          </a>
          <span>
            Powered by{" "}
            <a href="https://paintpricing.com" target="_blank" rel="noopener noreferrer" className="font-medium text-[var(--brand)] hover:underline">
              PaintPricing.com
            </a>
          </span>
        </div>
      </div>
    </main>
  );
}
