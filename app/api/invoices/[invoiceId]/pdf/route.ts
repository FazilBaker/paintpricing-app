import { NextResponse } from "next/server";

import { invoicePdfResponse } from "@/lib/invoice-pdf";
import { normalizeInvoice } from "@/lib/invoices";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(_: Request, context: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await context.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase is not configured." }, { status: 500 });

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [{ data }, { data: profile }] = await Promise.all([
    supabase.from("invoices").select("*").eq("id", invoiceId).eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("payment_link, payment_instructions").eq("id", user.id).maybeSingle(),
  ]);
  if (!data) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });

  return invoicePdfResponse(
    normalizeInvoice(data as Record<string, unknown>),
    (profile?.payment_link as string | null) ?? null,
    (profile?.payment_instructions as string | null) ?? null,
  );
}
