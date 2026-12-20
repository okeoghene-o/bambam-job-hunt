-- Bambam's Big Job Hunt — daily job leads.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Run it AFTER Bambam has created her account, with her email filled in at the bottom.
--
-- How it works:
--   * public.leads holds job ads; she can read, add-to-applications and dismiss her own.
--   * The daily search never gets her password or a master key. It gets a "feed token"
--     that can only do two things: add new leads to her list, and list links she has
--     already seen (so it doesn't repeat them).

create table if not exists public.leads (
  user_id    uuid not null references auth.users (id) on delete cascade,
  id         text not null,
  link       text not null,
  status     text not null default 'new' check (status in ('new', 'added', 'dismissed')),
  found      date not null default current_date,
  closing    date,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create unique index if not exists leads_user_link on public.leads (user_id, link);

alter table public.leads enable row level security;
drop policy if exists "Read own leads"   on public.leads;
drop policy if exists "Update own leads" on public.leads;
drop policy if exists "Delete own leads" on public.leads;
create policy "Read own leads"   on public.leads for select to authenticated using ((select auth.uid()) = user_id);
create policy "Update own leads" on public.leads for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own leads" on public.leads for delete to authenticated using ((select auth.uid()) = user_id);
grant select, update, delete on public.leads to authenticated;

-- Feed tokens: nobody can read this table through the API.
create table if not exists public.lead_feed (
  token      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.lead_feed enable row level security;
revoke all on public.lead_feed from anon, authenticated;

create or replace function public.feed_date(v text) returns date
language sql immutable as $$
  select case when v ~ '^\d{4}-\d{2}-\d{2}$' then v::date end
$$;

-- Add up to 20 leads; also clears expired, untouched leads and keeps at most 80 new ones.
create or replace function public.add_leads(feed_token text, items jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid; it jsonb; n int; added int := 0; removed int := 0;
begin
  select user_id into uid from lead_feed where token = feed_token;
  if uid is null then raise exception 'invalid feed token'; end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 20 then
    raise exception 'items must be an array of at most 20 leads';
  end if;

  delete from leads where user_id = uid and status = 'new' and closing is not null and closing < current_date;
  get diagnostics removed = row_count;

  for it in select value from jsonb_array_elements(items) loop
    if coalesce(it->>'link', '') !~* '^https?://' or coalesce(it->>'role', '') = '' then continue; end if;
    if feed_date(it->>'closing') < current_date then continue; end if;
    insert into leads (user_id, id, link, found, closing, data)
    values (uid,
            coalesce(nullif(it->>'id', ''), md5(it->>'link')),
            it->>'link',
            coalesce(feed_date(it->>'found'), current_date),
            feed_date(it->>'closing'),
            it)
    on conflict do nothing;
    get diagnostics n = row_count;
    added := added + n;
  end loop;

  delete from leads where user_id = uid and status = 'new' and id in (
    select l.id from leads l where l.user_id = uid and l.status = 'new' order by l.found desc, l.created_at desc offset 80);

  return jsonb_build_object('added', added, 'expired_removed', removed);
end $$;

-- What she has already seen: every lead link (new, added or dismissed) and every application.
create or replace function public.lead_links(feed_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; res jsonb;
begin
  select user_id into uid from lead_feed where token = feed_token;
  if uid is null then raise exception 'invalid feed token'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into res from (
    select jsonb_build_object('link', link, 'role', data->>'role', 'employer', data->>'employer') as x
      from leads where user_id = uid
    union all
    select jsonb_build_object('link', a->>'link', 'role', a->>'role', 'employer', a->>'employer')
      from tracker t, jsonb_array_elements(coalesce(t.data->'apps', '[]'::jsonb)) a
     where t.user_id = uid
  ) s;
  return res;
end $$;

revoke all on function public.add_leads(text, jsonb) from public;
revoke all on function public.lead_links(text) from public;
grant execute on function public.add_leads(text, jsonb) to anon, authenticated;
grant execute on function public.lead_links(text) to anon, authenticated;

-- Link the daily search to Bambam's account.
-- >>> Replace the email below with the one Bambam signed up with, then run. <<<
-- Running it again with a different email moves the feed to that account.
delete from public.lead_feed
 where user_id <> (select id from auth.users where lower(email) = lower('BAMBAM_EMAIL_HERE'));

insert into public.lead_feed (token, user_id)
select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), id
  from auth.users
 where lower(email) = lower('BAMBAM_EMAIL_HERE')
   and not exists (select 1 from public.lead_feed f where f.user_id = auth.users.id);

select f.token as feed_token, u.email as linked_to
  from public.lead_feed f join auth.users u on u.id = f.user_id;
