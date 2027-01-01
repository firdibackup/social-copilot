-- Video editor, after QA: a cancelled job can be tried again, and one story makes one Reels at a time.
-- Every function keeps its signature, so the grants of the earlier migrations stay.

-- As before, and two tabs that ask for a Reels of the same story get one job, not two bills.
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
    and (case when p_kind in ('reel', 'render') then project_id = p_project_id
              when p_kind in ('media', 'import', 'image') then asset_id = p_asset_id else false end
      or (p_kind = 'reel' and user_id = p_user_id and account_id = p_account_id and payload->>'trendId' = p_payload->>'trendId'))) then return 'busy'; end if;
  if (select count(*) from public.video_jobs where user_id = p_user_id and kind = p_kind
    and created_at > now() - interval '24 hours') >= p_daily_limit then raise exception 'daily_limit'; end if;
  insert into public.video_jobs (id, user_id, account_id, kind, project_id, asset_id, payload)
    values (p_id, p_user_id, p_account_id, p_kind, p_project_id, p_asset_id, p_payload);
  return 'queued';
end $$;

-- As before, and a cancelled job too. One cancelled a moment ago may still have a worker on it: its lease and the credits
-- it holds stay on the row until that attempt lets go (or falls silent), and only then is the job claimed again. Its
-- credits go back once and the new attempt holds its own. Cancelling and retrying over and over ends at five a day.
create or replace function public.retry_video_job(p_user_id uuid, p_id uuid)
returns text language plpgsql set search_path = '' as $$
declare v_job public.video_jobs; v_again integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_jobs', 0));
  select * into v_job from public.video_jobs where id = p_id and user_id = p_user_id for update;
  if not found then raise exception 'job_not_found'; end if;
  if v_job.status not in ('failed', 'cancelled') then return 'repeat'; end if;
  if exists (select 1 from public.video_jobs where id <> p_id and status in ('pending', 'running') and kind = v_job.kind
    and (case when v_job.kind in ('reel', 'render') then project_id = v_job.project_id
              when v_job.kind in ('media', 'import', 'image') then asset_id = v_job.asset_id else false end
      or (v_job.kind = 'reel' and user_id = p_user_id and account_id = v_job.account_id and payload->>'trendId' = v_job.payload->>'trendId'))) then return 'busy'; end if;
  if v_job.status = 'cancelled' then
    v_again := case when v_job.created_at > now() - interval '24 hours' then coalesce((v_job.payload->>'retried')::integer, 0) else 0 end + 1;
    if v_again > 5 then raise exception 'daily_limit'; end if;
    v_job.payload := v_job.payload || jsonb_build_object('retried', v_again);
  end if;
  update public.video_jobs set status = 'pending', attempts = 0, error_code = null, step = '', progress = 0, payload = v_job.payload,
    next_attempt_at = null, finished_at = null, created_at = now() where id = p_id;
  if v_job.asset_id is not null then
    update public.video_assets set status = 'processing', error_code = null where id = v_job.asset_id and status = 'failed';
  end if;
  return 'queued';
end $$;

-- As before, and a job waiting again after a cancel is not handed out while the cancelled attempt still holds it.
create or replace function public.claim_video_job(p_kinds text[]) returns setof public.video_jobs
language plpgsql set search_path = '' as $$
declare v_job public.video_jobs; v_id uuid; v_last boolean;
begin
  for v_job in select * from public.video_jobs
    where lease is not null and status in ('running', 'cancelled', 'pending') and claimed_at < now() - interval '90 seconds'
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
    where j.status = 'pending' and j.lease is null and j.kind = any(p_kinds) and coalesce(j.next_attempt_at, j.created_at) <= now()
    -- A voice line takes a second and someone waits for it; then whoever has nothing running.
    order by j.kind <> 'voice', exists (select 1 from public.video_jobs r where r.user_id = j.user_id and r.status = 'running'), j.created_at
    for update of j skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.video_jobs set status = 'running', lease = gen_random_uuid(), claimed_at = now(),
    attempts = attempts + 1, error_code = null, step = '', progress = 0 where id = v_id returning *;
end $$;

notify pgrst, 'reload schema';
