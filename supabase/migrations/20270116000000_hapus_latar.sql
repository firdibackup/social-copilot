-- Hapus latar in the video editor: a job of kind 'cutout' makes a file without its background out of another one. Only
-- adds; the site and worker of before this file keep working. Run before deploying them.

-- What it was made of: a file of the video editor or a photo of the Aset page, so no foreign key. `cut_key` is the green
-- screen that makes a film's painted background see-through.
alter table public.video_assets
  add column if not exists cut_from uuid,
  add column if not exists cut_start_ms integer not null default 0 check (cut_start_ms >= 0),
  add column if not exists cut_key jsonb;
create index if not exists video_assets_cut_from on public.video_assets (cut_from) where cut_from is not null;

alter table public.video_jobs drop constraint video_jobs_kind_check;
alter table public.video_jobs add constraint video_jobs_kind_check
  check (kind in ('script', 'reel', 'render', 'media', 'import', 'voice', 'image', 'subtitle', 'cutout'));

-- As in 20270108000000, with the new kind.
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
              when p_kind in ('media', 'import', 'image', 'cutout') then asset_id = p_asset_id else false end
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

-- As in 20261229000000, and: what a file without its background was made of stays as long as that file, to bring it back.
create or replace function public.video_unused_assets(p_limit integer)
returns setof public.video_assets language sql stable set search_path = '' as $$
  select a.* from public.video_assets a
    where a.created_at < now() - interval '1 day'
      and (a.origin not in ('upload', 'record', 'ai') or a.status in ('uploading', 'failed'))
      and not exists (select 1 from public.video_project_media m where m.video_asset_id = a.id)
      and not exists (select 1 from public.video_jobs j where j.asset_id = a.id and j.status in ('pending', 'running'))
      and not exists (select 1 from public.video_assets c where c.cut_from = a.id)
    order by a.created_at limit p_limit;
$$;

notify pgrst, 'reload schema';
