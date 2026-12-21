-- Quote tracking: sent, viewed, accepted, followed up.
--
-- Added 2026-12-21. Lets the painter see what happened after a quote left their hands, without
-- sending any email: the client page records views and accepts, the dashboard shows status and
-- which quotes need a follow-up, and follow-ups go out from the painter's own phone.
--
-- Safe to run more than once. Only adds nullable columns and a guard trigger, so existing quotes
-- and existing code keep working before and after it runs.
--
-- Who writes what:
--   sent_at, followed_up_at       painter, through their own session (RLS: own quotes)
--   view_count, *_viewed_at,      server only (service role) from the public share page.
--   accepted_at, accepted_name    The guard below reverts browser writes, so a painter can't
--                                 fake "Accepted" from the console and the client page can't be
--                                 bypassed.

begin;

alter table public.quotes
  add column if not exists sent_at timestamptz,
  add column if not exists first_viewed_at timestamptz,
  add column if not exists last_viewed_at timestamptz,
  add column if not exists view_count integer not null default 0,
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_name text,
  add column if not exists followed_up_at timestamptz;

create or replace function public.guard_quote_tracking_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.view_count      := 0;
    new.first_viewed_at := null;
    new.last_viewed_at  := null;
    new.accepted_at     := null;
    new.accepted_name   := null;
  else
    new.view_count      := old.view_count;
    new.first_viewed_at := old.first_viewed_at;
    new.last_viewed_at  := old.last_viewed_at;
    new.accepted_at     := old.accepted_at;
    new.accepted_name   := old.accepted_name;
  end if;

  return new;
end;
$$;

drop trigger if exists quotes_guard_tracking on public.quotes;
create trigger quotes_guard_tracking
  before insert or update on public.quotes
  for each row execute function public.guard_quote_tracking_columns();

commit;
