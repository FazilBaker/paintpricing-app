-- Follow-up reminders and live alerts by browser push.
--
-- Added 2026-12-22. Painters turn on alerts once per device. The app then buzzes them when a
-- client opens or accepts a quote, and on day 2, 5 and 10 of a quote with no answer. Push goes
-- through the browser's own push service (Google, Apple, Mozilla), so there is no email, no SMS
-- provider and nothing to register with a carrier.
--
-- Safe to run more than once. Only adds a table and two nullable or defaulted columns.

begin;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- Server only. RLS on with no policies means the browser can't read or write it; the app reaches
-- it through the service role after checking who is signed in.
alter table public.push_subscriptions enable row level security;

alter table public.quotes
  add column if not exists reminder_count integer not null default 0,
  add column if not exists last_reminder_at timestamptz;

commit;
