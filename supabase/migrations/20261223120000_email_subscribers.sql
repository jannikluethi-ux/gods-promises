-- Standalone morning-promise subscribers (no account).
--
-- Apply on his-promise-daily (ref ixxeidpdgktzvcbucosq) AFTER
-- 20261110223000_search_feedback.sql. Do not run this against production
-- until the owner has reviewed it. Until it is applied, POST /api/subscribe
-- fails closed (503) and the morning-email cron simply has no subscribers
-- to send to; account holders with the profile opt-in are unaffected.
--
-- A visitor types an email address into the homepage form. The row starts
-- 'pending'; only after the address owner clicks the confirmation link in
-- the confirmation email (double opt-in) does the cron send to it. The
-- unsubscribe link in every message sets the row to 'unsubscribed' with the
-- same signed-token flow account holders use (the subscriber id is a uuid,
-- so the existing token format works unchanged).
--
-- Both tables are server-only: RLS is on, there are no policies, and anon /
-- authenticated get no privileges at all. The Vercel functions use the
-- service role, which bypasses RLS.

create table if not exists public.email_subscribers (
  id              uuid primary key default gen_random_uuid(),
  email           text not null,
  status          text not null default 'pending'
                  check (status in ('pending', 'confirmed', 'unsubscribed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  confirmed_at    timestamptz,
  unsubscribed_at timestamptz
);

comment on table public.email_subscribers is
  'Homepage morning-promise subscribers without an account. Server-only; double opt-in; status is the consent record.';
comment on column public.email_subscribers.email is
  'Stored lower-cased by the subscribe endpoint. Unique case-insensitively.';

-- One row per address, however it was typed.
create unique index if not exists email_subscribers_email_lower_idx
  on public.email_subscribers (lower(email));

create index if not exists email_subscribers_confirmed_idx
  on public.email_subscribers (id)
  where status = 'confirmed';

create or replace function hpd_private.touch_email_subscriber()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;

drop trigger if exists email_subscribers_touch on public.email_subscribers;
create trigger email_subscribers_touch
  before update on public.email_subscribers
  for each row execute function hpd_private.touch_email_subscriber();

alter table public.email_subscribers enable row level security;

revoke all on table public.email_subscribers from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.email_subscribers from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.email_subscribers from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update on table public.email_subscribers to service_role';
  end if;
end $$;

-- Send log for subscribers. Kept separate from public.daily_email_sends,
-- whose user_id references auth.users; subscribers have no auth user.
create table if not exists public.subscriber_email_sends (
  subscriber_id uuid not null references public.email_subscribers (id) on delete cascade,
  zurich_date   date not null,
  created_at    timestamptz not null default now(),
  primary key (subscriber_id, zurich_date)
);

comment on table public.subscriber_email_sends is
  'Server-only record of morning emails already handed to Resend for homepage subscribers, keyed by subscriber and Zurich date. No message body.';

alter table public.subscriber_email_sends enable row level security;

revoke all on table public.subscriber_email_sends from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.subscriber_email_sends from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.subscriber_email_sends from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert on table public.subscriber_email_sends to service_role';
  end if;
end $$;

-- No policies on either table: anon and authenticated cannot see or write
-- subscriber data. service_role bypasses RLS on the hosted project.

notify pgrst, 'reload schema';
