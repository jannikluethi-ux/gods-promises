-- Checks for the standalone email subscriber tables.
-- Run on a THROWAWAY database after all migrations (never production):
--   node tests/run-sql.js
-- Every check raises on failure. The script rolls back its own rows.
\set ON_ERROR_STOP 1
begin;

do $$
declare
  n int;
  st text;
  sid uuid;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.email_subscribers'::regclass) then
    raise exception 'RLS disabled on email_subscribers';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.subscriber_email_sends'::regclass) then
    raise exception 'RLS disabled on subscriber_email_sends';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
             and tablename in ('email_subscribers', 'subscriber_email_sends')) then
    raise exception 'subscriber tables must have no policies';
  end if;
  if has_table_privilege('anon', 'public.email_subscribers', 'SELECT')
     or has_table_privilege('anon', 'public.email_subscribers', 'INSERT')
     or has_table_privilege('anon', 'public.email_subscribers', 'UPDATE')
     or has_table_privilege('anon', 'public.email_subscribers', 'DELETE')
     or has_table_privilege('authenticated', 'public.email_subscribers', 'SELECT')
     or has_table_privilege('authenticated', 'public.email_subscribers', 'INSERT')
     or has_table_privilege('authenticated', 'public.email_subscribers', 'UPDATE')
     or has_table_privilege('authenticated', 'public.email_subscribers', 'DELETE')
     or has_table_privilege('anon', 'public.subscriber_email_sends', 'SELECT')
     or has_table_privilege('anon', 'public.subscriber_email_sends', 'INSERT')
     or has_table_privilege('authenticated', 'public.subscriber_email_sends', 'SELECT')
     or has_table_privilege('authenticated', 'public.subscriber_email_sends', 'INSERT') then
    raise exception 'browser role can touch the subscriber tables';
  end if;
  if not has_table_privilege('service_role', 'public.email_subscribers', 'SELECT')
     or not has_table_privilege('service_role', 'public.email_subscribers', 'INSERT')
     or not has_table_privilege('service_role', 'public.email_subscribers', 'UPDATE')
     or not has_table_privilege('service_role', 'public.subscriber_email_sends', 'SELECT')
     or not has_table_privilege('service_role', 'public.subscriber_email_sends', 'INSERT') then
    raise exception 'service_role is missing subscriber privileges';
  end if;

  -- Server path: a pending row is created, then confirmed, then logged.
  insert into public.email_subscribers (email) values ('reader@example.invalid')
  returning id into sid;
  select status into st from public.email_subscribers where id = sid;
  if st <> 'pending' then raise exception 'new subscriber must start pending, got %', st; end if;

  begin
    insert into public.email_subscribers (email) values ('READER@example.invalid');
    raise exception 'case-insensitive duplicate email accepted';
  exception when unique_violation then null;
  end;

  begin
    insert into public.email_subscribers (email, status) values ('bad@example.invalid', 'comped');
    raise exception 'invalid subscriber status accepted';
  exception when check_violation then null;
  end;

  update public.email_subscribers
     set status = 'confirmed', confirmed_at = now()
   where id = sid;
  insert into public.subscriber_email_sends (subscriber_id, zurich_date)
  values (sid, date '2026-12-23');
  begin
    insert into public.subscriber_email_sends (subscriber_id, zurich_date)
    values (sid, date '2026-12-23');
    raise exception 'duplicate subscriber send accepted';
  exception when unique_violation then null;
  end;

  update public.email_subscribers
     set status = 'unsubscribed', unsubscribed_at = now()
   where id = sid;
  select count(*) into n from public.email_subscribers where status = 'confirmed';
  if n <> 0 then raise exception 'unsubscribed row still counts as confirmed'; end if;

  -- Deleting the subscriber removes its send log.
  delete from public.email_subscribers where id = sid;
  select count(*) into n from public.subscriber_email_sends where subscriber_id = sid;
  if n <> 0 then raise exception 'send log survived subscriber delete'; end if;
end $$;

-- Browser roles see nothing even when rows exist.
insert into public.email_subscribers (email, status) values ('second@example.invalid', 'confirmed');
set local role anon;
do $$
declare n int;
begin
  begin
    select count(*) into n from public.email_subscribers;
    if n <> 0 then raise exception 'anon read subscriber rows'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'email subscriber checks: all passed' as result;
rollback;
