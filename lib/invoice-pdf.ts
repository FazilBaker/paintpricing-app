import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";

import { InvoicePdfDocument } from "@/components/invoices/invoice-pdf-document";
import { formatInvoiceNumber, type InvoiceRecord } from "@/lib/invoices";

/** Render an invoice to a PDF response. Shared by the painter route and the public /i/ route. */
export async function invoicePdfResponse(
  invoice: InvoiceRecord,
  paymentLink: string | null,
  paymentInstructions: string | null,
) {
  let pdf: Buffer;
  try {
    pdf = await renderToBuffer(InvoicePdfDocument({ invoice, paymentLink, paymentInstructions }));
  } catch {
    return NextResponse.json({ error: "Failed to render PDF." }, { status: 500 });
  }
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${formatInvoiceNumber(invoice.number)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
