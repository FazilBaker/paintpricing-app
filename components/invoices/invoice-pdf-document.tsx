import { Document, Image, Link, Page, StyleSheet, Text, View } from "@react-pdf/renderer";

import {
  INVOICE_KIND_LABEL,
  balanceDue,
  formatInvoiceNumber,
  formatIsoDate,
  formatMoney,
  paymentHref,
  type InvoiceRecord,
} from "@/lib/invoices";

const NAVY = "#1E3A5F";
const MUTED = "#64748B";
const LINE = "#E2E8F0";
const SOFT = "#E8EEF6";
const TEXT = "#1A1A2E";
const GREEN = "#16A34A";

const s = StyleSheet.create({
  page: { paddingBottom: 50, fontSize: 10, color: TEXT, fontFamily: "Helvetica" },
  bar: { height: 5, backgroundColor: NAVY },
  body: { paddingHorizontal: 40, paddingTop: 24 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  logo: { width: 52, height: 52, objectFit: "contain", marginRight: 10 },
  biz: { fontFamily: "Helvetica-Bold", fontSize: 15, color: NAVY, marginBottom: 3 },
  muted: { color: MUTED, fontSize: 9, marginBottom: 1.5 },
  kind: { fontFamily: "Helvetica-Bold", fontSize: 9, color: NAVY, textTransform: "uppercase", letterSpacing: 1, textAlign: "right" },
  number: { fontFamily: "Helvetica-Bold", fontSize: 18, textAlign: "right", marginTop: 2 },
  right: { color: MUTED, fontSize: 9, textAlign: "right", marginTop: 2 },
  hr: { height: 1, backgroundColor: LINE, marginVertical: 16 },
  label: { fontFamily: "Helvetica-Bold", fontSize: 8, color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 4 },
  strong: { fontFamily: "Helvetica-Bold", fontSize: 11, marginBottom: 2 },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4, marginTop: 14 },
  line: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  totals: { backgroundColor: SOFT, paddingVertical: 8, paddingHorizontal: 10 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 3 },
  due: { fontFamily: "Helvetica-Bold", fontSize: 16, color: NAVY },
  payBox: { marginTop: 18, borderWidth: 1.5, borderColor: NAVY, borderRadius: 6, padding: 12 },
  payLink: { color: NAVY, fontFamily: "Helvetica-Bold", fontSize: 11, textDecoration: "underline", marginTop: 4 },
  paid: { marginTop: 14, padding: 8, backgroundColor: "#DCFCE7", color: GREEN, fontFamily: "Helvetica-Bold", borderRadius: 4 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, textAlign: "center", color: MUTED, fontSize: 8 },
});

export function InvoicePdfDocument({
  invoice,
  paymentLink,
  paymentInstructions,
}: {
  invoice: InvoiceRecord;
  paymentLink: string | null;
  paymentInstructions: string | null;
}) {
  const b = invoice.branding;
  const due = balanceDue(invoice);
  const href = paymentHref(paymentLink, due);
  const isPaid = invoice.status === "paid";
  const isVoid = invoice.status === "void";

  return (
    <Document title={`${formatInvoiceNumber(invoice.number)} ${b.businessName ?? ""}`.trim()}>
      <Page size="LETTER" style={s.page}>
        <View style={s.bar} />
        <View style={s.body}>
          <View style={s.row}>
            <View style={{ flexDirection: "row", maxWidth: 300 }}>
              {b.logoUrl ? <Image src={b.logoUrl} style={s.logo} /> : null}
              <View>
                <Text style={s.biz}>{b.businessName}</Text>
                {b.phone ? <Text style={s.muted}>{b.phone}</Text> : null}
                {b.businessEmail ? <Text style={s.muted}>{b.businessEmail}</Text> : null}
                {b.website ? <Text style={s.muted}>{b.website}</Text> : null}
                {b.licenseNumber ? <Text style={s.muted}>Lic# {b.licenseNumber}</Text> : null}
              </View>
            </View>
            <View>
              <Text style={s.kind}>{INVOICE_KIND_LABEL[invoice.kind]}</Text>
              <Text style={s.number}>{formatInvoiceNumber(invoice.number)}</Text>
              <Text style={s.right}>Issued {formatIsoDate(invoice.issueDate)}</Text>
              {invoice.dueDate && !isPaid && !isVoid ? (
                <Text style={s.right}>
                  {invoice.dueDate <= invoice.issueDate ? "Due on receipt" : `Due ${formatIsoDate(invoice.dueDate)}`}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={s.hr} />

          <View style={s.row}>
            <View style={{ maxWidth: 260 }}>
              <Text style={s.label}>Bill to</Text>
              <Text style={s.strong}>{invoice.client.name || "Customer"}</Text>
              {invoice.client.address ? <Text style={s.muted}>{invoice.client.address}</Text> : null}
              {invoice.client.email ? <Text style={s.muted}>{invoice.client.email}</Text> : null}
              {invoice.client.phone ? <Text style={s.muted}>{invoice.client.phone}</Text> : null}
            </View>
            {invoice.title ? (
              <View style={{ maxWidth: 220 }}>
                <Text style={s.label}>Project</Text>
                <Text style={s.strong}>{invoice.title}</Text>
              </View>
            ) : null}
          </View>

          {isVoid ? <Text style={[s.paid, { backgroundColor: SOFT, color: MUTED }]}>VOID. Nothing is owed on this invoice.</Text> : null}
          {isPaid ? (
            <Text style={s.paid}>PAID IN FULL{invoice.paidAt ? ` on ${formatIsoDate(invoice.paidAt)}` : ""}. Thank you!</Text>
          ) : null}

          <View style={s.table}>
            {invoice.lines.map((line, i) => (
              <View key={i} style={s.line} wrap={false}>
                <Text style={{ maxWidth: 380, color: line.amount < 0 ? MUTED : TEXT }}>{line.label}</Text>
                <Text>{line.amount < 0 ? `-${formatMoney(-line.amount)}` : formatMoney(line.amount)}</Text>
              </View>
            ))}
            <View style={s.totals}>
              <View style={s.totalRow}>
                <Text style={{ fontFamily: "Helvetica-Bold" }}>Invoice total</Text>
                <Text style={{ fontFamily: "Helvetica-Bold" }}>{formatMoney(invoice.amount)}</Text>
              </View>
              {invoice.amountPaid > 0 ? (
                <View style={s.totalRow}>
                  <Text style={{ color: GREEN }}>Paid</Text>
                  <Text style={{ color: GREEN }}>-{formatMoney(invoice.amountPaid)}</Text>
                </View>
              ) : null}
              {!isVoid ? (
                <View style={[s.totalRow, { marginTop: 4, alignItems: "flex-end" }]}>
                  <Text style={{ fontFamily: "Helvetica-Bold", color: NAVY }}>Amount due</Text>
                  <Text style={s.due}>{formatMoney(due)}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {!isPaid && !isVoid && due > 0 && (href || paymentInstructions) ? (
            <View style={s.payBox} wrap={false}>
              <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11 }}>How to pay</Text>
              {href ? (
                <Link src={href} style={s.payLink}>
                  Pay {formatMoney(due)} online: {href}
                </Link>
              ) : null}
              {paymentInstructions ? (
                <Text style={{ marginTop: href ? 8 : 4, lineHeight: 1.4 }}>{paymentInstructions}</Text>
              ) : null}
              <Text style={[s.muted, { marginTop: 6 }]}>
                Please include {formatInvoiceNumber(invoice.number)} with your payment.
              </Text>
            </View>
          ) : null}

          {invoice.notes ? (
            <View style={{ marginTop: 16 }}>
              <Text style={s.label}>Notes</Text>
              <Text style={{ lineHeight: 1.4 }}>{invoice.notes}</Text>
            </View>
          ) : null}
        </View>
        <Text style={s.footer} fixed>
          {b.businessName}  |  {formatInvoiceNumber(invoice.number)}
        </Text>
      </Page>
    </Document>
  );
}
