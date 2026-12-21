-- Jobs and invoices, phase 1 + 2 (docs/PLAN_jobs_invoices_dashboard.md).
--
-- 1. Quotes get a customer lifecycle: draft -> sent -> viewed -> accepted / declined.
--    The customer side (viewed, accepted, declined, the name they typed) is written ONLY by the
--    server (service role) from the public /q/ page. A browser session must not be able to forge
--    "the customer accepted", so the guard below reverts those columns for anon/authenticated,
--    the same pattern as guard_profile_privileged_columns. The painter can still mark a quote
--    accepted by hand (customer said yes on the phone), which also goes through a server action.
--
-- 2. Invoices. PaintPricing never holds money: an invoice carries a Pay button that opens the
--    painter's OWN payment link, plus free text payment instructions. Payment is recorded by the
--    painter. profiles gets payment_link + payment_instructions, which the painter edits freely.
--
-- Safe to run more than once.

begin;

-- 1. Quote lifecycle ------------------------------------------------------------------------------
alter table public.quotes add column if not exists status text not null default 'draft';
alter table public.quotes add column if not exists sent_at timestamptz;
alter table public.quotes add column if not exists viewed_at timestamptz;
alter table public.quotes add column if not exists accepted_at timestamptz;
alter table public.quotes add column if not exists accepted_name text;
alter table public.quotes add column if not exists accepted_by text;      -- 'customer' or 'painter'
alter table public.quotes add column if not exists declined_at timestamptz;
alter table public.quotes add column if not exists decline_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'quotes_status_check') then
    alter table public.quotes add constraint quotes_status_check
      check (status in ('draft', 'sent', 'viewed', 'accepted', 'declined'));
  end if;
end $$;

-- Backfill: until now an unlocked quote was shown to the painter as "Sent".
update public.quotes
   set status = 'sent'
 where is_unlocked and status = 'draft';
-- (sent_at is NOT backfilled: 20261221_quote_tracking reminders key off it, and old dates would
-- fire day 2/5/10 pushes for months-old quotes. Applied to production as a follow-up on 2026-12-21.)

create or replace function public.guard_quote_lifecycle()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  -- sent_at is deliberately NOT guarded: the painter's own session sets it (20261221).
  if tg_op = 'INSERT' then
    new.status         := 'draft';
    new.viewed_at      := null;
    new.accepted_at    := null;
    new.accepted_name  := null;
    new.accepted_by    := null;
    new.declined_at    := null;
    new.decline_reason := null;
  else
    new.status         := old.status;
    new.viewed_at      := old.viewed_at;
    new.accepted_at    := old.accepted_at;
    new.accepted_name  := old.accepted_name;
    new.accepted_by    := old.accepted_by;
    new.declined_at    := old.declined_at;
    new.decline_reason := old.decline_reason;
  end if;

  return new;
end;
$$;

drop trigger if exists quotes_guard_lifecycle on public.quotes;
create trigger quotes_guard_lifecycle
  before insert or update on public.quotes
  for each row execute function public.guard_quote_lifecycle();

create index if not exists quotes_user_status_idx on public.quotes(user_id, status);


-- 2. How the painter gets paid --------------------------------------------------------------------
alter table public.profiles add column if not exists payment_link text;
alter table public.profiles add column if not exists payment_instructions text;


-- 3. Invoices -------------------------------------------------------------------------------------
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quote_id uuid references public.quotes(id) on delete set null,
  number integer not null,
  kind text not null default 'full' check (kind in ('full', 'deposit', 'balance')),
  status text not null default 'unpaid' check (status in ('unpaid', 'partly_paid', 'paid', 'void')),
  title text not null default '',
  client jsonb not null default '{}'::jsonb,      -- {name, email, phone, address}
  branding jsonb not null default '{}'::jsonb,    -- snapshot of the quote branding
  lines jsonb not null default '[]'::jsonb,       -- [{label, amount}] for display, sums to amount
  amount numeric not null check (amount > 0),
  amount_paid numeric not null default 0 check (amount_paid >= 0),
  issue_date date not null default current_date,
  due_date date,
  notes text not null default '',
  payments jsonb not null default '[]'::jsonb,    -- [{amount, method, date, recorded_at}]
  paid_at timestamptz,
  share_token text unique not null,
  sent_at timestamptz,
  viewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, number)
);

create index if not exists invoices_user_idx on public.invoices(user_id, created_at desc);
create index if not exists invoices_quote_idx on public.invoices(quote_id);

alter table public.invoices enable row level security;

drop policy if exists "Users can read own invoices" on public.invoices;
create policy "Users can read own invoices"
  on public.invoices for select
  using (auth.uid() = user_id);

-- Writes go through server actions with the service role, after an ownership check. No insert,
-- update or delete policy for browser sessions, so nothing about an invoice can be forged from the
-- console (amount, paid status, viewed_at).

commit;

notify pgrst, 'reload schema';
