-- Bambam's Big Job Hunt — database setup.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- One row per person holds their whole tracker as JSON.
-- Row-level security means each signed-in person can only read and write their own row.

create table if not exists public.tracker (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.tracker enable row level security;

drop policy if exists "Read own tracker"   on public.tracker;
drop policy if exists "Create own tracker" on public.tracker;
drop policy if exists "Update own tracker" on public.tracker;
drop policy if exists "Delete own tracker" on public.tracker;

create policy "Read own tracker"   on public.tracker for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own tracker" on public.tracker for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own tracker" on public.tracker for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Delete own tracker" on public.tracker for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.tracker to authenticated;
