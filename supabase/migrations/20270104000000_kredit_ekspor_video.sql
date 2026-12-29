-- Kredit ekspor video (owner, 2026-12-29): an export costs credits (task video_export, 20 by default, Admin › Paket &
-- kredit), again free for 24 hours; the export of a Reels made from a story is in that Reels' price. Each plan has its
-- exports per day (videoDaily in billing_catalog's JSON, so no column here). A free account gets a few in total.
-- Additive: the site and the worker from before this keep working, their exports stay free.

alter table public.ai_generations drop constraint ai_generations_task_check;
alter table public.ai_generations add constraint ai_generations_task_check check (task in (
  'captions', 'ideas', 'rewrite', 'hashtags', 'image', 'image_plan', 'brand_profile', 'brand_visual', 'brand_strategy', 'content',
  'content_slide', 'slide_edit', 'caption_edit', 'content_ideas', 'content_script', 'website_catalog', 'asset_tags', 'reply_draft',
  'template_analysis', 'reference_labels', 'chat', 'deep_search', 'chat_summary', 'threads_write', 'threads_edit', 'magic_layers',
  'editorial_reference', 'video_export'));

-- How this export was paid for; null for one from before this. The 24 hours are counted from the finished_at of the last
-- one that is not a repeat, so they need no column of their own on the project.
alter table public.video_jobs add column if not exists charge text check (charge in ('paid', 'trial', 'reel', 'repeat'));

alter table public.app_settings
  add column if not exists trial_videos integer not null default 1 check (trial_videos between 0 and 1000),
  add column if not exists trial_video_seconds integer not null default 60 check (trial_video_seconds between 3 and 90),
  add column if not exists trial_video_repeats integer not null default 3 check (trial_video_repeats between 0 and 100),
  add column if not exists trial_video_storage_mb integer not null default 200 check (trial_video_storage_mb between 1 and 100000),
  add column if not exists trial_video_days integer not null default 7 check (trial_video_days between 1 and 365);

create or replace function public.enqueue_video_job(p_id uuid, p_user_id uuid, p_account_id text, p_kind text, p_project_id uuid, p_asset_id uuid,
  p_payload jsonb, p_daily_limit integer)
returns text language plpgsql set search_path = '' as $$
declare v_all integer; v_made integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_jobs', 0));
  if p_project_id is not null and not exists (select 1 from public.video_projects
    where id = p_project_id and user_id = p_user_id and account_id = p_account_id) then raise exception 'project_not_found'; end if;
  if p_asset_id is not null and not exists (select 1 from public.video_assets
    where id = p_asset_id and user_id = p_user_id and account_id = p_account_id) then raise exception 'asset_not_found'; end if;
  if exists (select 1 from public.video_jobs where status in ('pending', 'running') and kind = p_kind
    and (case when p_kind in ('reel', 'render') then project_id = p_project_id
              when p_kind in ('media', 'import', 'image') then asset_id = p_asset_id else false end
      or (p_kind = 'reel' and user_id = p_user_id and account_id = p_account_id and payload->>'trendId' = p_payload->>'trendId'))) then return 'busy'; end if;
  select count(*), count(*) filter (where status not in ('failed', 'cancelled')) into v_all, v_made
    from public.video_jobs where user_id = p_user_id and kind = p_kind and created_at > now() - interval '24 hours';
  -- An export that failed or was stopped takes none of the plan's exports; every try still counts for the server's own limit.
  if (case when p_kind = 'render' then v_made else v_all end) >= p_daily_limit or v_all >= greatest(p_daily_limit, 30) then
    raise exception 'daily_limit';
  end if;
  insert into public.video_jobs (id, user_id, account_id, kind, project_id, asset_id, payload)
    values (p_id, p_user_id, p_account_id, p_kind, p_project_id, p_asset_id, p_payload);
  return 'queued';
end $$;

-- The part of storage_used() that is in the video editor's bucket: a free account has room of its own for it, so one
-- video never blocks its carousels.
create or replace function public.video_storage_used(p_user_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0) from storage.objects o
    where o.bucket_id = 'video' and o.name like p_user_id::text || '/%';
$$;

-- Projects exported on the free account's allowance whose newest export is older than p_days, with the files only they
-- use. Never one of a user who had a paid period at any time since that export, one on the Instagram schedule, or one
-- with work under way.
create or replace function public.video_trial_expired(p_days integer, p_limit integer)
returns table (id uuid, user_id uuid, account_id text, asset_ids uuid[]) language sql stable set search_path = '' as $$
  select p.id, p.user_id, p.account_id, array(
      select m.video_asset_id from public.video_project_media m where m.project_id = p.id
        and not exists (select 1 from public.video_project_media o where o.video_asset_id = m.video_asset_id and o.project_id <> p.id))
    from public.video_projects p
    join lateral (select max(j.finished_at) as at, bool_or(j.charge = 'trial') as trial, bool_or(j.charge = 'paid') as paid
      from public.video_jobs j where j.project_id = p.id and j.kind = 'render' and j.status = 'ready') e on true
    where e.trial and not coalesce(e.paid, false) and e.at < now() - make_interval(days => p_days)
      and not exists (select 1 from public.payments b where b.user_id = p.user_id and b.status = 'paid' and b.period_end > e.at)
      and not exists (select 1 from public.video_jobs j where j.project_id = p.id and j.status in ('pending', 'running'))
      and not exists (select 1 from public.post_videos v join public.posts s on s.id = v.post_id
        where v.project_id = p.id and s.status in ('scheduled', 'publishing'))
    order by e.at limit p_limit;
$$;

revoke execute on function public.video_storage_used(uuid), public.video_trial_expired(integer, integer) from public, anon, authenticated;
grant execute on function public.video_storage_used(uuid), public.video_trial_expired(integer, integer) to service_role;
