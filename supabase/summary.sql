-- Bambam's Big Job Hunt — read-only weekly summary for the Sunday check-in.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- It uses the same feed token as the daily job search. With that token, the check-in can
-- read only what it needs for the weekly numbers: her roles' titles, statuses and dates,
-- the weekly plan numbers, the dates of outreach messages and wins she logged, and her current job leads.
-- It can't change anything, and it never sees her prep notes, stories, photo, win text or who she contacted.

create or replace function public.weekly_summary(feed_token text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid; t jsonb; res jsonb;
begin
  select user_id into uid from lead_feed where token = feed_token;
  if uid is null then raise exception 'invalid feed token'; end if;

  select data into t from tracker where user_id = uid;
  t := coalesce(t, '{}'::jsonb);

  select jsonb_build_object(
    'apps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', a->>'role', 'employer', a->>'employer', 'status', a->>'status',
        'applied', a->>'applied', 'followed', a->>'followed', 'closing', a->>'closing',
        'next', a->>'next', 'nextDate', a->>'nextDate', 's100', a->>'s100'))
      from jsonb_array_elements(coalesce(t->'apps', '[]'::jsonb)) a), '[]'::jsonb),
    'weeks', coalesce(t->'weeks', '{}'::jsonb),
    'plan_start', coalesce(t->>'planStart', '2026-12-21'),
    'outreach_dates', coalesce((
      select jsonb_agg(o->>'date') from jsonb_array_elements(coalesce(t->'outreach', '[]'::jsonb)) o), '[]'::jsonb),
    'win_dates', coalesce((
      select jsonb_agg(w->>'date') from jsonb_array_elements(coalesce(t->'wins', '[]'::jsonb)) w), '[]'::jsonb),
    'leads', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role', l.data->>'role', 'employer', l.data->>'employer', 'found', l.found,
        'closing', l.closing, 'status', l.status, 'fit', l.data->>'fit', 's100', l.data->>'s100'))
      from leads l where l.user_id = uid), '[]'::jsonb)
  ) into res;
  return res;
end $$;

revoke all on function public.weekly_summary(text) from public;
grant execute on function public.weekly_summary(text) to anon, authenticated;
