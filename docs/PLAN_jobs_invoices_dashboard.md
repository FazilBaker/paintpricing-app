# Plan: jobs, invoices, profit and dashboard (draft 2026-12-21)

Trigger: first churn feedback. Barbara Reed (Barbara Reed Painting LLC) stopped using PaintPricing because she needs
"a way to process payment through invoicing". Rule from Faz: PaintPricing never holds painters' money.

Goal: PaintPricing goes from "a quote PDF maker" to "where a painting job lives from quote to paid", with the painter's
own numbers (profit, margin, what is owed) on one screen.

---

## What the app already has (checked in code 2026-12-21)

| Piece | Where | Reuse for |
|---|---|---|
| Public no-login quote page | `app/q/[token]/page.tsx` | Customer accept button, invoice page |
| Branded PDF | `components/quotes/quote-pdf-document.tsx` | Invoice PDF (same layout, different title and totals) |
| Settings with branding and custom fields | `app/(app)/settings/page.tsx`, `profiles` table | "How you get paid" section, crew cost |
| Per-quote numbers saved in `quote_data.summary` | `lib/types.ts` QuoteSummary | Profit math: `laborHours`, `laborTotal`, `materialBaseTotal` (cost) vs `materialsTotal` (sell), `subtotal`, `discount`, `taxTotal`, `grandTotal` |
| Email sending | Resend, `lib/email.ts` | Sending invoices, payment reminders |
| Product analytics | PostHog | Tracking whether painters use the new features |

What is missing:
- A job status. The dashboard only knows "locked" or "sent". Nothing records that a customer viewed, accepted or paid.
- Invoices of any kind.
- The painter's real labor cost. `hourly_labor_rate` is what they CHARGE per hour, not what the crew costs, so true profit
  cannot be calculated yet. Materials can: `materialBaseTotal` is cost and `materialsTotal` is sell.

---

## Phase 1: job pipeline (foundation, about 2 days)

Every later feature hangs off a status, so this goes first.

- Add `status` to quotes: `draft`, `sent`, `viewed`, `accepted`, `declined`, `invoiced`, `paid`.
- Record a view the first time a customer opens the `/q/` link (not when the painter opens it).
- Add an **Accept quote** button to the customer page: customer types their name, ticks a box, status becomes accepted,
  painter gets an email. This replaces the print and sign box for most customers.
- Dashboard list shows real status chips and lets the painter filter by them.

## Phase 2: invoices with a Pay button (about 2 to 3 days)

- New `invoices` table: number (per painter, INV-0001), quote id, line items copied from the quote, due date,
  amount, optional deposit, status (`unpaid`, `partly_paid`, `paid`, `void`), paid date, payment method note.
- **Turn into invoice** on an accepted quote, one tap. Editable before sending (add change orders, remove items).
- **Deposit invoices**: common in painting (for example a share up front, rest on completion). Two invoices from one job.
- Settings, "How you get paid": a payment link (PayPal.me, Stripe Payment Link, Square, Venmo) plus free text
  instructions (Zelle phone or email, checks payable to). We only print what the painter types. Recommend Zelle details
  over full bank account numbers, because anyone with the invoice link can see them.
- Customer invoice page `/i/[token]` and PDF with a big **Pay now** button that opens the painter's link.
  PayPal.me links can carry the amount (true one click). Other links may need the customer to type the amount.
- Painter marks paid (full or partial) from the app. Optional automatic reminder email when overdue.
- Money never touches PaintPricing.

## Phase 3: profit panel, the painter's internal numbers (about 2 days)

Shown only to the painter, never on the customer page or PDF.

- New settings: **crew cost per hour** (what labor really costs them, wages plus payroll) and optional
  **overhead per job** (insurance, truck, software, a flat amount or a share of the price).
- On every quote, a panel: price, materials cost, labor cost (hours x crew cost), overhead, **gross profit**,
  **margin**, and **effective hourly rate** (profit plus labor divided by hours).
- A warning when a quote falls under the painter's own target margin, before it is sent.
- After the job: optional **actuals** (real hours, real gallons, real material spend), so the painter sees
  estimated vs actual profit per job. This is the feature that teaches them to price better.

## Phase 4: dashboard (about 2 to 3 days)

Top of the dashboard, this month vs last month:
- **Booked** (accepted work), **Collected** (paid), **Owed to you** (unpaid invoices, overdue in red)
- **Win rate** (accepted out of sent), **Average job size**, **Average margin**

Below:
- Pipeline strip: sent, viewed, accepted, invoiced, paid, with counts and dollar totals.
- "Needs attention" list: quotes viewed but not answered after a few days, invoices overdue, quotes expiring.
- Simple monthly chart of booked vs collected, and margin per job.

## Phase 5 (later, only if painters ask): Stripe Connect (about 3 to 5 days)

Painter connects their own Stripe account once. Pay button opens a checkout with the exact amount, customer pays by card
or bank, invoice marks itself paid by webhook. Payouts go directly to the painter's Stripe account; PaintPricing holds
nothing and can take no fee. Needs a PaintPricing Stripe platform account set up by Faz.

---

## Order and validation

Activation history matters here: about 8 real users in 4 months and very few real quotes. Build in this order and show
each piece to Barbara (and any of the other 4 who reply) before the next:

1. Phase 1 + Phase 2 together (the thing she asked for). About 1 week.
2. Phase 3 (profit panel), which is also the strongest marketing hook ("know your margin before you send").
3. Phase 4 dashboard once there is real status and invoice data to show.
4. Phase 5 only on demand.

## Open decisions for Faz

- Which of these are paid plan only, and what the free tier keeps.
- Deposit invoices in the first version or later.
- Overhead as a flat amount per job, a share of the price, or both.
- Whether the customer Accept step needs a typed signature or just a name and checkbox.
