-- The video editor, second part: pictures by AI made from the editor, subtitles heard from a video or recording, and a
-- library of CC0 music. Only adds; the site and worker of before this file keep working. Run before deploying them.

-- image: a picture by AI, asked for in the editor; subtitle: the words of a file, heard by Whisper.
alter table public.video_jobs drop constraint video_jobs_kind_check;
alter table public.video_jobs add constraint video_jobs_kind_check
  check (kind in ('reel', 'render', 'media', 'import', 'voice', 'image', 'subtitle'));
drop index public.video_jobs_one_asset;
create unique index video_jobs_one_asset on public.video_jobs (asset_id)
  where status in ('pending', 'running') and kind in ('media', 'import', 'image');

-- music: a track of the library (src/lib/video/music-library.json). Its file, library/<id>.m4a in the video bucket, is
-- shared by everyone and never deleted with a row.
alter table public.video_assets drop constraint video_assets_origin_check;
alter table public.video_assets add constraint video_assets_origin_check
  check (origin in ('upload', 'record', 'voice', 'boost', 'commons', 'pexels', 'pixabay', 'link', 'ai', 'music'));

-- As before, and a picture by AI has one job for its file too.
create or replace function public.enqueue_video_job(p_id uuid, p_user_id uuid, p_account_id text, p_kind text, p_project_id uuid, p_asset_id uuid,
  p_payload jsonb, p_daily_limit integer)
returns text language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_jobs', 0));
  if p_project_id is not null and not exists (select 1 from public.video_projects
    where id = p_project_id and user_id = p_user_id and account_id = p_account_id) then raise exception 'project_not_found'; end if;
  if p_asset_id is not null and not exists (select 1 from public.video_assets
    where id = p_asset_id and user_id = p_user_id and account_id = p_account_id) then raise exception 'asset_not_found'; end if;
  if exists (select 1 from public.video_jobs where status in ('pending', 'running') and kind = p_kind
    and case when p_kind in ('reel', 'render') then project_id = p_project_id
             when p_kind in ('media', 'import', 'image') then asset_id = p_asset_id else false end) then return 'busy'; end if;
  if (select count(*) from public.video_jobs where user_id = p_user_id and kind = p_kind
    and created_at > now() - interval '24 hours') >= p_daily_limit then raise exception 'daily_limit'; end if;
  insert into public.video_jobs (id, user_id, account_id, kind, project_id, asset_id, payload)
    values (p_id, p_user_id, p_account_id, p_kind, p_project_id, p_asset_id, p_payload);
  return 'queued';
end $$;

create or replace function public.retry_video_job(p_user_id uuid, p_id uuid)
returns text language plpgsql set search_path = '' as $$
declare v_job public.video_jobs;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_jobs', 0));
  select * into v_job from public.video_jobs where id = p_id and user_id = p_user_id for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status <> 'failed' then return 'repeat'; end if;
  if exists (select 1 from public.video_jobs where id <> p_id and status in ('pending', 'running') and kind = v_job.kind
    and case when v_job.kind in ('reel', 'render') then project_id = v_job.project_id
             when v_job.kind in ('media', 'import', 'image') then asset_id = v_job.asset_id else false end) then return 'busy'; end if;
  update public.video_jobs set status = 'pending', attempts = 0, error_code = null, step = '', progress = 0,
    next_attempt_at = null, finished_at = null, created_at = now() where id = p_id;
  if v_job.asset_id is not null then
    update public.video_assets set status = 'processing', error_code = null where id = v_job.asset_id and status = 'failed';
  end if;
  return 'queued';
end $$;

-- As before, and the shared music stays.
create or replace function public.video_lost_objects(p_limit integer)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
    where o.bucket_id = 'video' and o.created_at < now() - interval '1 day'
      and o.name not like 'library/%'
      and not exists (select 1 from public.video_assets a where o.name in (a.raw_path, a.storage_path, a.proxy_path, a.poster_path))
      and not exists (select 1 from public.video_projects p where o.name in (p.render->>'path', p.render->>'coverPath'))
      and not exists (select 1 from public.post_videos v where v.storage_path = o.name)
    order by o.created_at limit p_limit;
$$;

-- As before, and a picture by AI, which was paid for, stays until its owner deletes it.
create or replace function public.video_unused_assets(p_limit integer)
returns setof public.video_assets language sql stable set search_path = '' as $$
  select a.* from public.video_assets a
    where a.created_at < now() - interval '1 day'
      and (a.origin not in ('upload', 'record', 'ai') or a.status in ('uploading', 'failed'))
      and not exists (select 1 from public.video_project_media m where m.video_asset_id = a.id)
      and not exists (select 1 from public.video_jobs j where j.asset_id = a.id and j.status in ('pending', 'running'))
    order by a.created_at limit p_limit;
$$;

notify pgrst, 'reload schema';
