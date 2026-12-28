-- The video editor: projects, their video, audio and picture files, one queue for everything that runs in the
-- sigap-video process, and posts that go out as Reels. Only adds; the site and worker of before this file keep working.
-- Run before deploying the site.

-- The editor's files. Private like media, but bigger; the server checks each file with ffprobe after the upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('video', 'video', false, 209715200, null)
on conflict (id) do nothing;

create table public.video_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text,
  title text not null check (char_length(title) between 1 and 120),
  doc jsonb not null check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 1000000),
  -- Counts every save; a tab that saves over a newer one is refused instead of undoing the other tab's work.
  revision integer not null default 1,
  -- The story a Boost reel is made from: trendId, source, url, title.
  source jsonb,
  -- The script by scene, for editing a scene's words later.
  script jsonb,
  caption text not null default '',
  -- The last finished render: path, coverPath, durationMs, width, height, bytes, revision.
  render jsonb,
  rendered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index video_projects_owner on public.video_projects (user_id, account_id, updated_at desc);

create table public.video_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text,
  kind text not null check (kind in ('video', 'audio', 'image')),
  -- uploading: a signed link was given; processing: the worker has the file; ready; failed.
  status text not null default 'uploading' check (status in ('uploading', 'processing', 'ready', 'failed')),
  -- upload is the owner's own file and stays in the library; the others go when no project uses them.
  origin text not null check (origin in ('upload', 'record', 'voice', 'boost', 'commons', 'pexels', 'pixabay', 'link', 'ai')),
  title text not null default '' check (char_length(title) <= 200),
  -- raw_path is the file as uploaded, deleted once the normalised one exists.
  raw_path text,
  storage_path text,
  proxy_path text,
  poster_path text,
  duration_ms integer check (duration_ms >= 0),
  width integer check (width > 0),
  height integer check (height > 0),
  size_bytes bigint check (size_bytes >= 0),
  has_audio boolean not null default false,
  -- Loudness 0..100, evenly spread over the whole length.
  waveform jsonb,
  license text not null default '',
  credit text not null default '',
  source_url text check (source_url is null or octet_length(source_url) <= 2000),
  -- The owner said they may use this file (links they pasted).
  rights_confirmed_at timestamptz,
  error_code text,
  created_at timestamptz not null default now(),
  check (status <> 'ready' or storage_path is not null)
);
create index video_assets_owner on public.video_assets (user_id, account_id, created_at desc);

-- What each project uses. The keys stop a photo or clip from being deleted while a video still shows it.
create table public.video_project_media (
  project_id uuid not null references public.video_projects (id) on delete cascade,
  asset_id uuid references public.assets (id),
  video_asset_id uuid references public.video_assets (id),
  check (num_nonnulls(asset_id, video_asset_id) = 1),
  unique (project_id, asset_id),
  unique (project_id, video_asset_id)
);
create index video_project_media_asset on public.video_project_media (asset_id) where asset_id is not null;
create index video_project_media_video on public.video_project_media (video_asset_id) where video_asset_id is not null;

create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text,
  project_id uuid references public.video_projects (id) on delete cascade,
  asset_id uuid references public.video_assets (id) on delete cascade,
  -- reel: a project from a Boost story; render: the MP4; media: normalise an upload; import: fetch from a source;
  -- voice: read a line aloud.
  kind text not null check (kind in ('reel', 'render', 'media', 'import', 'voice')),
  status text not null default 'pending' check (status in ('pending', 'running', 'ready', 'failed', 'cancelled')),
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  -- Where it is, as a key the site translates, and 0..100.
  step text not null default '',
  progress smallint not null default 0 check (progress between 0 and 100),
  error_code text,
  attempts integer not null default 0,
  lease uuid,
  claimed_at timestamptz,
  next_attempt_at timestamptz,
  -- What this attempt holds of the owner's credits, given back when the worker dies on it.
  reservation_id uuid,
  trial_use text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index video_jobs_one_project on public.video_jobs (project_id, kind)
  where status in ('pending', 'running') and kind in ('reel', 'render');
create unique index video_jobs_one_asset on public.video_jobs (asset_id)
  where status in ('pending', 'running') and kind in ('media', 'import');
create index video_jobs_open on public.video_jobs (created_at) where status in ('pending', 'running');
create index video_jobs_held on public.video_jobs (claimed_at) where lease is not null;
create index video_jobs_owner on public.video_jobs (user_id, kind, created_at desc);
create index video_jobs_project on public.video_jobs (project_id, created_at desc);

-- A post that goes out as a Reel. Its cover is the post's one photo, so lists and Kalender show it as usual.
create table public.post_videos (
  post_id uuid primary key references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.video_projects (id) on delete set null,
  storage_path text not null,
  duration_ms integer not null,
  width integer not null,
  height integer not null,
  created_at timestamptz not null default now()
);
create index post_videos_project on public.post_videos (project_id);
create index post_videos_path on public.post_videos (storage_path);

create trigger stamp_account before insert on public.video_projects for each row execute function public.stamp_account();
create trigger stamp_account before insert on public.video_assets for each row execute function public.stamp_account();

alter table public.video_projects enable row level security;
alter table public.video_assets enable row level security;
alter table public.video_project_media enable row level security;
alter table public.video_jobs enable row level security;
alter table public.post_videos enable row level security;
revoke all on public.video_projects, public.video_assets, public.video_project_media, public.video_jobs, public.post_videos
  from anon, authenticated;

-- Records what a project uses. Every id has to be the owner's own photo or a ready file of theirs.
create function public.link_video_media(p_user_id uuid, p_id uuid, p_media uuid[])
returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from unnest(p_media) as m (id)
    where not exists (select 1 from public.assets a where a.id = m.id and a.user_id = p_user_id)
      and not exists (select 1 from public.video_assets v where v.id = m.id and v.user_id = p_user_id and v.status = 'ready')) then
    raise exception 'invalid_media';
  end if;
  delete from public.video_project_media where project_id = p_id;
  insert into public.video_project_media (project_id, asset_id)
    select p_id, a.id from public.assets a where a.id = any(p_media) and a.user_id = p_user_id;
  insert into public.video_project_media (project_id, video_asset_id)
    select p_id, v.id from public.video_assets v where v.id = any(p_media) and v.user_id = p_user_id;
end $$;

create function public.create_video_project(p_user_id uuid, p_account_id text, p_title text, p_doc jsonb, p_media uuid[],
  p_source jsonb default null, p_script jsonb default null, p_caption text default '')
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  -- Two clicks at once must not pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_projects', 0));
  if (select count(*) from public.video_projects where user_id = p_user_id) >= 200 then raise exception 'too_many_projects'; end if;
  insert into public.video_projects (user_id, account_id, title, doc, source, script, caption)
    values (p_user_id, p_account_id, p_title, p_doc, p_source, p_script, coalesce(p_caption, '')) returning id into v_id;
  perform public.link_video_media(p_user_id, v_id, p_media);
  return v_id;
end $$;

-- The new revision; null when another tab saved first.
create function public.save_video_project(p_user_id uuid, p_account_id text, p_id uuid, p_revision integer, p_doc jsonb, p_media uuid[])
returns integer language plpgsql set search_path = '' as $$
declare v_revision integer;
begin
  select revision into v_revision from public.video_projects
    where id = p_id and user_id = p_user_id and account_id = p_account_id for update;
  if not found then raise exception 'project_not_found'; end if;
  if exists (select 1 from public.video_jobs where project_id = p_id and kind = 'reel' and status in ('pending', 'running')) then
    raise exception 'reel_in_progress';
  end if;
  if v_revision <> p_revision then return null; end if;
  perform public.link_video_media(p_user_id, p_id, p_media);
  update public.video_projects set doc = p_doc, revision = revision + 1, updated_at = now() where id = p_id;
  return v_revision + 1;
end $$;

-- 'queued', or 'busy' when that project or file already has this work waiting or running.
create function public.enqueue_video_job(p_id uuid, p_user_id uuid, p_account_id text, p_kind text, p_project_id uuid, p_asset_id uuid,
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
             when p_kind in ('media', 'import') then asset_id = p_asset_id else false end) then return 'busy'; end if;
  if (select count(*) from public.video_jobs where user_id = p_user_id and kind = p_kind
    and created_at > now() - interval '24 hours') >= p_daily_limit then raise exception 'daily_limit'; end if;
  insert into public.video_jobs (id, user_id, account_id, kind, project_id, asset_id, payload)
    values (p_id, p_user_id, p_account_id, p_kind, p_project_id, p_asset_id, p_payload);
  return 'queued';
end $$;

create function public.retry_video_job(p_user_id uuid, p_id uuid)
returns text language plpgsql set search_path = '' as $$
declare v_job public.video_jobs;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_jobs', 0));
  select * into v_job from public.video_jobs where id = p_id and user_id = p_user_id for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status <> 'failed' then return 'repeat'; end if;
  if exists (select 1 from public.video_jobs where id <> p_id and status in ('pending', 'running') and kind = v_job.kind
    and case when v_job.kind in ('reel', 'render') then project_id = v_job.project_id
             when v_job.kind in ('media', 'import') then asset_id = v_job.asset_id else false end) then return 'busy'; end if;
  update public.video_jobs set status = 'pending', attempts = 0, error_code = null, step = '', progress = 0,
    next_attempt_at = null, finished_at = null, created_at = now() where id = p_id;
  if v_job.asset_id is not null then
    update public.video_assets set status = 'processing', error_code = null where id = v_job.asset_id and status = 'failed';
  end if;
  return 'queued';
end $$;

-- True when it was still waiting or running. The worker that has it sees the change within a second or two and gives
-- its credits back; one that waited holds none.
create function public.cancel_video_job(p_user_id uuid, p_id uuid)
returns boolean language plpgsql set search_path = '' as $$
declare v_asset uuid;
begin
  update public.video_jobs set status = 'cancelled', finished_at = now()
    where id = p_id and user_id = p_user_id and status in ('pending', 'running') returning asset_id into v_asset;
  if not found then return false; end if;
  if v_asset is not null then
    update public.video_assets set status = 'failed', error_code = 'cancelled' where id = v_asset and status in ('uploading', 'processing');
  end if;
  return true;
end $$;

-- The worker's next job of these kinds, after clearing up behind a worker that died: what the attempt held goes back,
-- and the job waits again, or fails as 'stopped' after three attempts.
create function public.claim_video_job(p_kinds text[]) returns setof public.video_jobs
language plpgsql set search_path = '' as $$
declare v_job public.video_jobs; v_id uuid; v_last boolean;
begin
  for v_job in select * from public.video_jobs
    where lease is not null and status in ('running', 'cancelled') and claimed_at < now() - interval '90 seconds'
    for update skip locked
  loop
    if v_job.reservation_id is not null then perform public.settle_ai_credits(v_job.reservation_id, v_job.user_id, false); end if;
    if v_job.trial_use is not null then perform public.release_trial_use(v_job.user_id, v_job.trial_use); end if;
    v_last := v_job.status = 'running' and v_job.attempts >= 3;
    update public.video_jobs set lease = null, reservation_id = null, trial_use = null, next_attempt_at = null,
      status = case when v_job.status = 'cancelled' then 'cancelled' when v_last then 'failed' else 'pending' end,
      error_code = case when v_last then 'stopped' end,
      finished_at = case when v_last then now() else v_job.finished_at end
      where id = v_job.id;
    if v_last and v_job.asset_id is not null then
      update public.video_assets set status = 'failed', error_code = 'stopped' where id = v_job.asset_id and status = 'processing';
    end if;
  end loop;

  select j.id into v_id from public.video_jobs j
    where j.status = 'pending' and j.kind = any(p_kinds) and coalesce(j.next_attempt_at, j.created_at) <= now()
    -- A voice line takes a second and someone waits for it; then whoever has nothing running.
    order by j.kind <> 'voice', exists (select 1 from public.video_jobs r where r.user_id = j.user_id and r.status = 'running'), j.created_at
    for update of j skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.video_jobs set status = 'running', lease = gen_random_uuid(), claimed_at = now(),
    attempts = attempts + 1, error_code = null, step = '', progress = 0 where id = v_id returning *;
end $$;

-- Ends an attempt that still holds the job. p_status: ready, failed or pending (again at p_next). False = it was
-- cancelled or taken over, and nothing changes but the lease of a cancelled one.
create function public.settle_video_job(p_id uuid, p_lease uuid, p_status text, p_error text default null, p_result jsonb default null, p_next timestamptz default null)
returns boolean language plpgsql set search_path = '' as $$
declare v_asset uuid;
begin
  if p_status not in ('ready', 'failed', 'pending') then raise exception 'invalid_status'; end if;
  update public.video_jobs set status = p_status, error_code = p_error, result = p_result, next_attempt_at = p_next,
    lease = null, reservation_id = null, trial_use = null, progress = case when p_status = 'ready' then 100 else progress end,
    finished_at = case when p_status = 'pending' then null else now() end
    where id = p_id and lease = p_lease and status = 'running' returning asset_id into v_asset;
  if found then
    if p_status = 'failed' and v_asset is not null then
      update public.video_assets set status = 'failed', error_code = p_error where id = v_asset and status <> 'ready';
    end if;
    return true;
  end if;
  update public.video_jobs set lease = null, reservation_id = null, trial_use = null where id = p_id and lease = p_lease;
  return false;
end $$;

-- A Boost reel is made: its document goes into the project and the job ends, together or not at all.
create function public.finish_video_reel(p_id uuid, p_lease uuid, p_doc jsonb, p_media uuid[], p_script jsonb, p_caption text)
returns void language plpgsql set search_path = '' as $$
declare v_job public.video_jobs;
begin
  select * into v_job from public.video_jobs where id = p_id and lease = p_lease and status = 'running' and kind = 'reel' for update;
  if not found then raise exception 'generation_cancelled'; end if;
  perform public.link_video_media(v_job.user_id, v_job.project_id, p_media);
  update public.video_projects set doc = p_doc, script = p_script, caption = p_caption, revision = revision + 1, updated_at = now()
    where id = v_job.project_id;
  update public.video_jobs set status = 'ready', progress = 100, step = '', lease = null, reservation_id = null, trial_use = null,
    finished_at = now() where id = p_id;
end $$;

-- A render is stored. Answers the files of the render it replaces, except one a post still has to publish.
create function public.finish_video_render(p_id uuid, p_lease uuid, p_render jsonb)
returns text[] language plpgsql set search_path = '' as $$
declare v_job public.video_jobs; v_old jsonb;
begin
  select * into v_job from public.video_jobs where id = p_id and lease = p_lease and status = 'running' and kind = 'render' for update;
  if not found then raise exception 'generation_cancelled'; end if;
  select render into v_old from public.video_projects where id = v_job.project_id for update;
  update public.video_projects set render = p_render, rendered_at = now() where id = v_job.project_id;
  update public.video_jobs set status = 'ready', progress = 100, step = '', lease = null, finished_at = now() where id = p_id;
  return array(select path from unnest(array[v_old->>'path', v_old->>'coverPath']) as f (path)
    where path is not null and not exists (select 1 from public.post_videos v where v.storage_path = path));
end $$;

-- The project's Reel as a post: the draft it already has, or a new one. The same render is never posted twice.
create function public.save_reel_post(p_user_id uuid, p_account_id text, p_project_id uuid, p_cover uuid, p_caption text)
returns uuid language plpgsql set search_path = '' as $$
declare v_project public.video_projects; v_post uuid; v_status text; v_path text;
begin
  select * into v_project from public.video_projects
    where id = p_project_id and user_id = p_user_id and account_id = p_account_id for update;
  if not found then raise exception 'project_not_found'; end if;
  if v_project.render is null then raise exception 'not_rendered'; end if;
  if not exists (select 1 from public.assets where id = p_cover and user_id = p_user_id) then raise exception 'invalid_media'; end if;
  select p.id, p.status, v.storage_path into v_post, v_status, v_path from public.post_videos v join public.posts p on p.id = v.post_id
    where v.project_id = p_project_id and p.user_id = p_user_id
      and (p.status <> 'published' or v.storage_path = v_project.render->>'path')
    order by p.created_at desc limit 1 for update of p;
  if v_status = 'published' then raise exception 'already_published'; end if;
  if v_post is null then
    insert into public.posts (user_id, account_id, caption, status) values (p_user_id, p_account_id, p_caption, 'draft') returning id into v_post;
    insert into public.post_media (post_id, asset_id, position) values (v_post, p_cover, 0);
  else
    -- Refuses a post that is publishing, or that Instagram may already have.
    perform public.save_post(p_user_id, v_post, p_caption, 'draft', null, array[p_cover]);
  end if;
  insert into public.post_videos (post_id, user_id, project_id, storage_path, duration_ms, width, height)
    values (v_post, p_user_id, p_project_id, v_project.render->>'path', (v_project.render->>'durationMs')::integer,
      (v_project.render->>'width')::integer, (v_project.render->>'height')::integer)
    on conflict (post_id) do update set storage_path = excluded.storage_path, duration_ms = excluded.duration_ms,
      width = excluded.width, height = excluded.height;
  return v_post;
end $$;

-- Files no project uses any more: generated and fetched ones, and uploads that never finished. A day old, so undo works.
create function public.video_unused_assets(p_limit integer)
returns setof public.video_assets language sql stable set search_path = '' as $$
  select a.* from public.video_assets a
    where a.created_at < now() - interval '1 day'
      and (a.origin not in ('upload', 'record') or a.status in ('uploading', 'failed'))
      and not exists (select 1 from public.video_project_media m where m.video_asset_id = a.id)
      and not exists (select 1 from public.video_jobs j where j.asset_id = a.id and j.status in ('pending', 'running'))
    order by a.created_at limit p_limit;
$$;

-- Objects in the video bucket nothing points at: what a crash between storing a file and saving its row leaves behind.
create function public.video_lost_objects(p_limit integer)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
    where o.bucket_id = 'video' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.video_assets a where o.name in (a.raw_path, a.storage_path, a.proxy_path, a.poster_path))
      and not exists (select 1 from public.video_projects p where o.name in (p.render->>'path', p.render->>'coverPath'))
      and not exists (select 1 from public.post_videos v where v.storage_path = o.name)
    order by o.created_at limit p_limit;
$$;

-- As before, and the editor's files count too.
create or replace function public.storage_used(p_user_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata->>'size')::bigint), 0)
    from storage.objects o
   where o.bucket_id in ('media', 'brand', 'video')
     and o.name like p_user_id::text || '/%'
     and o.name not like p_user_id::text || '/stories/%';
$$;

-- As before, and a photo a video uses is not suggested for deletion.
create or replace function public.storage_cleanup_candidates(p_user_id uuid, p_limit integer default 100)
returns table (id uuid, size_bytes integer, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.size_bytes, a.created_at from public.assets a
    where a.user_id = p_user_id and (a.origin = 'ai' or a.storage_path like p_user_id::text || '/layers/%')
      and not exists (select 1 from public.post_media m where m.asset_id = a.id)
      and not exists (select 1 from public.thread_item_media t where t.asset_id = a.id)
      and not exists (select 1 from public.post_slides s where s.asset_id = a.id)
      and not exists (select 1 from public.slide_design_assets r where r.asset_id = a.id)
      and not exists (select 1 from public.canvas_template_assets r where r.asset_id = a.id)
      and not exists (select 1 from public.video_project_media v where v.asset_id = a.id)
    order by a.created_at asc, a.size_bytes desc limit least(greatest(p_limit, 1), 500);
$$;

revoke execute on function public.link_video_media(uuid,uuid,uuid[]),
  public.create_video_project(uuid,text,text,jsonb,uuid[],jsonb,jsonb,text),
  public.save_video_project(uuid,text,uuid,integer,jsonb,uuid[]),
  public.enqueue_video_job(uuid,uuid,text,text,uuid,uuid,jsonb,integer),
  public.retry_video_job(uuid,uuid), public.cancel_video_job(uuid,uuid), public.claim_video_job(text[]),
  public.settle_video_job(uuid,uuid,text,text,jsonb,timestamptz),
  public.finish_video_reel(uuid,uuid,jsonb,uuid[],jsonb,text), public.finish_video_render(uuid,uuid,jsonb),
  public.save_reel_post(uuid,text,uuid,uuid,text), public.video_unused_assets(integer), public.video_lost_objects(integer),
  public.storage_used(uuid), public.storage_cleanup_candidates(uuid,integer)
  from public, anon, authenticated;
grant execute on function public.link_video_media(uuid,uuid,uuid[]),
  public.create_video_project(uuid,text,text,jsonb,uuid[],jsonb,jsonb,text),
  public.save_video_project(uuid,text,uuid,integer,jsonb,uuid[]),
  public.enqueue_video_job(uuid,uuid,text,text,uuid,uuid,jsonb,integer),
  public.retry_video_job(uuid,uuid), public.cancel_video_job(uuid,uuid), public.claim_video_job(text[]),
  public.settle_video_job(uuid,uuid,text,text,jsonb,timestamptz),
  public.finish_video_reel(uuid,uuid,jsonb,uuid[],jsonb,text), public.finish_video_render(uuid,uuid,jsonb),
  public.save_reel_post(uuid,text,uuid,uuid,text), public.video_unused_assets(integer), public.video_lost_objects(integer),
  public.storage_used(uuid), public.storage_cleanup_candidates(uuid,integer)
  to service_role;

notify pgrst, 'reload schema';
