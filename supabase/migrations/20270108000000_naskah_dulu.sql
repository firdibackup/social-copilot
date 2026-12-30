-- Jadikan Reels, script first: a job of kind 'script' writes the text, and the 'reel' job starts only once its owner
-- approved it. Only adds; the site and worker of before this file keep working. Run before deploying them.

alter table public.video_jobs drop constraint video_jobs_kind_check;
alter table public.video_jobs add constraint video_jobs_kind_check
  check (kind in ('script', 'reel', 'render', 'media', 'import', 'voice', 'image', 'subtitle'));

-- As in 20270104000000, and: a story's script and its reel are never under way at the same time.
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
  if exists (select 1 from public.video_jobs where status in ('pending', 'running')
    and (kind = p_kind or (kind in ('script', 'reel') and p_kind in ('script', 'reel')))
    and (case when p_kind in ('script', 'reel', 'render') then project_id = p_project_id
              when p_kind in ('media', 'import', 'image') then asset_id = p_asset_id else false end
      or (p_kind in ('script', 'reel') and user_id = p_user_id and account_id = p_account_id and payload->>'trendId' = p_payload->>'trendId'))) then return 'busy'; end if;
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
