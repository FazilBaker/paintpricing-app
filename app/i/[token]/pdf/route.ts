import { NextResponse } from "next/server";

import { invoicePdfResponse } from "@/lib/invoice-pdf";
import { normalizeInvoice } from "@/lib/invoices";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

/** Customer-facing PDF of a shared invoice. The share token is the credential. */
export async function GET(_: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[a-z0-9]{6,32}$/.test(token)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const { data } = await admin.from("invoices").select("*").eq("share_token", token).maybeSingle();
  if (!data) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const invoice = normalizeInvoice(data as Record<string, unknown>);

  const { data: profile } = await admin
    .from("profiles")
    .select("payment_link, payment_instructions")
    .eq("id", invoice.userId)
    .maybeSingle();

  return invoicePdfResponse(
    invoice,
    (profile?.payment_link as string | null) ?? null,
    (profile?.payment_instructions as string | null) ?? null,
  );
}
