-- The quote a painter is still building, kept on their account instead of only in one browser.
--
-- Painters were adding six to eleven rooms, seeing the total and leaving without saving. The
-- builder already kept a draft in localStorage, but that dies with the tab on another device and
-- nothing on the account knew an unfinished quote existed, so nothing could bring them back to it.
--
-- Additive and nullable. The app reads these through lib/builder-draft.ts, which treats a missing
-- column as "no draft", so the code is safe to deploy before or after this runs.
--
-- No new policy is needed: "Users can update own profile" already covers it, and
-- guard_profile_privileged_columns only protects the billing, credit and moderation columns.

alter table public.profiles
  add column if not exists builder_draft jsonb,
  add column if not exists builder_draft_at timestamptz;
