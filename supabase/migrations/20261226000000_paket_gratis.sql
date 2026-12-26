-- Paket gratis (owner, 2026-12-26): the free plan's limits are set in Admin › Pengaturan instead of in code.
-- Defaults are the numbers that applied before. Lowering one takes nothing back: only the next use is refused.
-- trial_daily_contents (20261123000000) is on the same card now.
alter table public.app_settings
  add column if not exists trial_contents integer not null default 2 check (trial_contents between 0 and 100),
  add column if not exists trial_contents_bonus integer not null default 1 check (trial_contents_bonus between 0 and 100),
  add column if not exists trial_max_slides integer not null default 5 check (trial_max_slides between 1 and 10),
  add column if not exists trial_chat_messages integer not null default 10 check (trial_chat_messages between 0 and 1000),
  add column if not exists trial_revisions integer not null default 2 check (trial_revisions between 0 and 1000),
  add column if not exists trial_writing integer not null default 6 check (trial_writing between 0 and 1000),
  add column if not exists trial_publish integer not null default 3 check (trial_publish between 0 and 1000);

-- As 20261123000000, with the carousels from app_settings: 3 trial credits per carousel, the bonus after a real
-- Instagram login. Still decided here, so a worker on older code cannot give more.
create or replace function public.trial_content_allowance(p_user uuid)
returns integer language sql stable set search_path = '' as $$
  select 3 * (
    coalesce((select s.trial_contents from public.app_settings s limit 1), 2)
    + case when exists (
        select 1 from public.instagram_connections c where c.user_id = p_user and c.instagram_user_id not like 'pra-%'
      ) then coalesce((select s.trial_contents_bonus from public.app_settings s limit 1), 1) else 0 end
  );
$$;

-- As 20261222000000, with `connected` read from the connection itself: the allowance no longer tells it.
create or replace function public.trial_status(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'content_limit', public.trial_content_allowance(p_user) / 3,
    'content_used', least(public.trial_credits_used(p_user), public.trial_content_allowance(p_user)) / 3,
    'chat_used', coalesce((
      select used from public.sigap_daily_usage where user_id = p_user and day = '1970-01-01'::date and task = 'chat'
    ), 0),
    'revision_used', coalesce((select used from public.trial_usage where user_id = p_user and task = 'revision'), 0),
    'publish_used', coalesce((select used from public.trial_usage where user_id = p_user and task = 'publish'), 0),
    'connected', exists (
      select 1 from public.instagram_connections c where c.user_id = p_user and c.instagram_user_id not like 'pra-%'
    )
  );
$$;

notify pgrst, 'reload schema';
