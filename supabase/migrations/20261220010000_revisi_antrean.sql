-- A revision of one slide ("Merevisi slide 2") runs in the background. The click only queues it; the worker rewrites the
-- text, draws the image and puts it in the post, so it lands even when the owner leaves the page, the connection
-- drops or the site is deployed meanwhile. Pisah ajaib and Pisahkan objek still run inside their request and use the
-- same table only to be cancelled: their rows have no asset_id and no lease.
-- Run before deploying the site. The site and worker of before this file keep working with it.

alter table public.slide_edit_jobs drop constraint slide_edit_jobs_status_check;
alter table public.slide_edit_jobs add constraint slide_edit_jobs_status_check
  check (status in ('pending', 'running', 'ready', 'failed', 'cancelled'));
alter table public.slide_edit_jobs
  add column account_id text,
  -- The image being revised; null for the work that runs inside its request. No foreign key: the image may be deleted.
  add column asset_id uuid,
  -- The image that took its place.
  add column result_asset_id uuid,
  -- instruction, language, attachmentPath.
  add column payload jsonb not null default '{}'::jsonb,
  -- One attempt of the worker; refreshed (claimed_at) while it works, so one that died is noticed.
  add column lease uuid,
  add column claimed_at timestamptz,
  add column attempts integer not null default 0,
  add column next_attempt_at timestamptz,
  -- Why it failed: quota, trial, busy, connection, server, refused, changed, locked, storage, stopped, other.
  add column error_code text,
  -- What this attempt holds of the owner's quota, given back when the worker dies on it.
  add column reservation_id uuid,
  add column trial_use text,
  add column finished_at timestamptz;

-- One revision per slide at a time: a second click cannot start, or charge, another.
create unique index slide_edit_jobs_one_active on public.slide_edit_jobs (post_id, asset_id)
  where status in ('pending', 'running') and asset_id is not null;
create index slide_edit_jobs_open on public.slide_edit_jobs (created_at) where status in ('pending', 'running');
create index slide_edit_jobs_held on public.slide_edit_jobs (claimed_at) where status = 'cancelled' and lease is not null;

-- 'queued', 'repeat' (this very click is stored already), 'busy' (the slide is being revised) or 'cancelled' (the
-- cancellation came first).
create function public.enqueue_slide_edit(p_user_id uuid, p_account_id text, p_post_id uuid, p_asset_id uuid,
  p_id uuid, p_payload jsonb)
returns text language plpgsql set search_path = '' as $$
declare v_status text;
begin
  perform 1 from public.posts where id = p_post_id and user_id = p_user_id and account_id = p_account_id
    and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null for update;
  if not found then raise exception 'post_locked'; end if;
  select status into v_status from public.slide_edit_jobs
    where id = p_id and user_id = p_user_id and post_id = p_post_id;
  if found then return case when v_status = 'cancelled' then 'cancelled' else 'repeat' end; end if;
  if not exists (select 1 from public.post_media where post_id = p_post_id and asset_id = p_asset_id) then
    raise exception 'slide_not_found';
  end if;
  if exists (select 1 from public.slide_edit_jobs
    where post_id = p_post_id and asset_id = p_asset_id and status in ('pending', 'running')) then
    return 'busy';
  end if;
  insert into public.slide_edit_jobs (id, user_id, account_id, post_id, asset_id, payload, status)
    values (p_id, p_user_id, p_account_id, p_post_id, p_asset_id, p_payload, 'pending');
  return 'queued';
end $$;

-- Coba lagi: the failed revision waits for the worker again, with its instruction and attachment. Same answers.
create function public.retry_slide_edit(p_user_id uuid, p_account_id text, p_id uuid)
returns text language plpgsql set search_path = '' as $$
declare v_job public.slide_edit_jobs;
begin
  select * into v_job from public.slide_edit_jobs
    where id = p_id and user_id = p_user_id and account_id = p_account_id and asset_id is not null;
  if not found then raise exception 'slide_not_found'; end if;
  perform 1 from public.posts where id = v_job.post_id and user_id = p_user_id
    and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null for update;
  if not found then raise exception 'post_locked'; end if;
  if not exists (select 1 from public.post_media where post_id = v_job.post_id and asset_id = v_job.asset_id) then
    raise exception 'slide_not_found';
  end if;
  if exists (select 1 from public.slide_edit_jobs where post_id = v_job.post_id and asset_id = v_job.asset_id
    and id <> p_id and status in ('pending', 'running')) then
    return 'busy';
  end if;
  update public.slide_edit_jobs set status = 'pending', attempts = 0, error_code = null, lease = null, claimed_at = null,
    next_attempt_at = null, finished_at = null, created_at = now()
    where id = p_id and status = 'failed';
  return case when found then 'queued' else 'repeat' end;
end $$;

-- The worker's next revision. First it clears up after a worker that died: what the attempt held of the quota goes back,
-- and the revision waits again, or fails as 'stopped' after three attempts.
create function public.claim_slide_edit() returns setof public.slide_edit_jobs
language plpgsql set search_path = '' as $$
declare v_job public.slide_edit_jobs; v_id uuid;
begin
  for v_job in select * from public.slide_edit_jobs
    where lease is not null and status in ('running', 'cancelled') and claimed_at < now() - interval '90 seconds'
    for update skip locked
  loop
    if v_job.reservation_id is not null then
      perform public.settle_ai_credits(v_job.reservation_id, v_job.user_id, false);
    end if;
    if v_job.trial_use is not null then perform public.release_trial_use(v_job.user_id, v_job.trial_use); end if;
    update public.slide_edit_jobs set lease = null, reservation_id = null, trial_use = null,
      status = case when v_job.status = 'cancelled' then 'cancelled' when v_job.attempts >= 3 then 'failed' else 'pending' end,
      error_code = case when v_job.status = 'running' and v_job.attempts >= 3 then 'stopped' end,
      finished_at = case when v_job.status = 'running' and v_job.attempts >= 3 then now() else v_job.finished_at end,
      next_attempt_at = null
      where id = v_job.id;
  end loop;
  -- Work inside a request that never came back (Vercel stops it after 5 minutes).
  update public.slide_edit_jobs set status = 'failed', error_code = 'stopped', finished_at = now()
    where status = 'running' and lease is null and created_at < now() - interval '15 minutes';

  -- Someone with nothing running goes first, so one owner's ten slides don't hold up the next owner's one.
  select j.id into v_id from public.slide_edit_jobs j
    where j.status = 'pending' and coalesce(j.next_attempt_at, j.created_at) <= now()
    order by exists (select 1 from public.slide_edit_jobs r
      where r.user_id = j.user_id and r.status = 'running' and r.lease is not null), j.created_at
    for update of j skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.slide_edit_jobs set status = 'running', lease = gen_random_uuid(), claimed_at = now(),
    attempts = attempts + 1, error_code = null where id = v_id returning *;
end $$;

-- As before, and for a queued revision only the attempt that still holds it may put its image in the post.
create or replace function public.finish_slide_edit(p_user_id uuid, p_id uuid, p_replacement jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_post uuid;
begin
  select post_id into v_post from public.slide_edit_jobs where id = p_id and user_id = p_user_id;
  perform 1 from public.posts where id = v_post for update;
  perform 1 from public.slide_edit_jobs where id = p_id and user_id = p_user_id and status = 'running'
    and (lease is null or lease = (p_replacement->>'lease')::uuid) for update;
  if not found then raise exception 'generation_cancelled'; end if;
  perform public.replace_slide(p_user_id, v_post, (p_replacement->>'oldAssetId')::uuid,
    (p_replacement->>'newAssetId')::uuid, p_replacement->>'headline', p_replacement->>'scene',
    p_replacement->>'format', p_replacement->>'role', (p_replacement->>'referenceImageId')::uuid,
    (p_replacement->>'productGroupId')::uuid, (p_replacement->>'includeLogo')::boolean, p_replacement->>'example');
  update public.slide_edit_jobs set status = 'ready', result_asset_id = (p_replacement->>'newAssetId')::uuid,
    finished_at = now() where id = p_id;
end $$;

-- The four functions below are as before, with a waiting revision treated like a running one.
create or replace function public.cancel_generation(p_user_id uuid, p_account_id text, p_post_id uuid,
  p_target text, p_id uuid default null)
returns boolean language plpgsql set search_path = '' as $$
declare v_changed integer := 0; v_rows integer := 0;
begin
  if p_target not in ('content', 'images', 'slide', 'edit') then raise exception 'invalid_target'; end if;
  if p_target in ('slide', 'edit') and p_id is null then raise exception 'invalid_target'; end if;
  perform 1 from public.content_jobs where post_id = p_post_id and user_id = p_user_id and account_id = p_account_id for update;
  perform 1 from public.posts where id = p_post_id and user_id = p_user_id and account_id = p_account_id
    and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null for update;
  if not found then return false; end if;

  if p_target = 'edit' then
    -- A cancellation arriving before the server action starts leaves a tombstone.
    insert into public.slide_edit_jobs(id, user_id, post_id, status)
      values(p_id, p_user_id, p_post_id, 'cancelled')
      on conflict(id) do update set status = 'cancelled'
        where slide_edit_jobs.user_id = p_user_id and slide_edit_jobs.post_id = p_post_id
          and slide_edit_jobs.status in ('pending', 'running', 'cancelled');
    get diagnostics v_changed = row_count;
    return v_changed > 0;
  end if;

  if p_target = 'content' then
    update public.content_jobs set status = 'cancelled', lease = null, error = null
      where post_id = p_post_id and user_id = p_user_id and account_id = p_account_id
        and status in ('pending', 'running', 'cancelled');
    get diagnostics v_changed = row_count;
  end if;
  update public.post_slides set status = 'cancelled', lease = null, error = null,
    next_attempt_at = null, updated_at = now()
    where post_id = p_post_id and user_id = p_user_id and status in ('pending', 'generating', 'cancelled')
      and (p_target <> 'slide' or id = p_id);
  get diagnostics v_rows = row_count;
  return v_changed + v_rows > 0;
end $$;

create or replace function public.schedule_sigap_post(p_user_id uuid, p_account_id text, p_id uuid, p_scheduled_at timestamptz)
returns void language plpgsql set search_path = '' as $$
declare v_post public.posts;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_account_id || ':schedule', 0));
  perform 1 from public.content_jobs where post_id = p_id for update;
  select * into v_post from public.posts where id = p_id and user_id = p_user_id and account_id = p_account_id for update;
  if not found then raise exception 'wrong_account'; end if;
  if v_post.status = 'scheduled' and v_post.scheduled_at = p_scheduled_at then return; end if;
  if v_post.status <> 'draft' or v_post.ig_container_id is not null then raise exception 'post_locked'; end if;
  if p_scheduled_at is null or p_scheduled_at < now() + interval '2 minutes' then raise exception 'invalid_time'; end if;
  if exists(select 1 from public.content_jobs where post_id = p_id and (kind = 'script' or status <> 'ready'))
    or exists(select 1 from public.post_slides where post_id = p_id and status <> 'ready')
    or exists(select 1 from public.slide_edit_jobs where post_id = p_id and status in ('pending', 'running')) then
    raise exception 'content_not_ready';
  end if;
  if exists(select 1 from public.posts where user_id = p_user_id and account_id = p_account_id
    and id <> p_id and scheduled_at = p_scheduled_at and status in ('scheduled', 'publishing', 'published')) then
    raise exception 'slot_taken';
  end if;
  perform public.schedule_post(p_user_id, p_id, p_scheduled_at);
end $$;

create or replace function public.archive_account(p_user_id uuid, p_email text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

  -- Before disconnect_instagram removes the connections the usernames come from.
  insert into public.account_archives (user_id, email, instagram_username, threads_username, active_until)
  values (
    p_user_id,
    p_email,
    (select username from public.instagram_connections where user_id = p_user_id),
    (select username from public.threads_connections where user_id = p_user_id),
    (select max(period_end) from public.payments where user_id = p_user_id and status = 'paid')
  )
  on conflict (user_id) do nothing;

  -- A running worker sees its lease gone and stops before it spends credits or saves anything.
  update public.content_jobs set status = 'cancelled', lease = null, error = null
   where user_id = p_user_id and status in ('pending', 'running');

  perform public.disconnect_instagram(p_user_id);

  -- Scheduled posts of every account, not only the connected one, and retries waiting on next_attempt_at.
  -- arm_threads disarms their Threads versions.
  update public.posts set status = 'draft', next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status = 'scheduled';
  -- A Threads version or Story still waiting after its post went out.
  update public.post_threads set due_at = null, next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status = 'pending';
  update public.post_stories set due_at = null, next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status = 'pending';

  update public.post_slides set status = 'cancelled', lease = null, error = null, next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status in ('pending', 'generating');
  update public.slide_edit_jobs set status = 'cancelled'
   where user_id = p_user_id and status in ('pending', 'running');

  -- The Mayar webhook still confirms an expired row Mayar reports paid (late payments are honoured), so a
  -- link paid after this starts a period on the archived user. That money is a refund; nothing reaches a new account.
  update public.payments set status = 'expired', checkout_key = null
   where user_id = p_user_id and status = 'pending';
end;
$$;

-- A list of photos saved while a revision runs would put the old image back, or drop the new one.
create or replace function public.save_post(
  p_user_id      uuid,
  p_id           uuid,
  p_caption      text,
  p_status       text,
  p_scheduled_at timestamptz,
  p_asset_ids    uuid[]
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_instagram boolean := true;
begin
  if p_status not in ('draft', 'scheduled') then
    raise exception 'invalid_status';
  end if;
  if coalesce(cardinality(p_asset_ids), 0) > 10 then
    raise exception 'invalid_media';
  end if;
  if exists (
    select 1
      from unnest(p_asset_ids) as media (asset_id)
     where not exists (select 1 from public.assets where id = media.asset_id and user_id = p_user_id)
  ) then
    raise exception 'invalid_media';
  end if;

  if v_id is null then
    insert into public.posts (user_id, caption, status, scheduled_at)
    values (p_user_id, p_caption, p_status, p_scheduled_at)
    returning id into v_id;
  else
    update public.posts
       set caption = p_caption, status = p_status, scheduled_at = p_scheduled_at,
           attempt_count = 0, next_attempt_at = null, locked_at = null, last_error = null,
           updated_at = now()
     where id = v_id
       and user_id = p_user_id
       and status in ('draft', 'scheduled', 'failed', 'cancelled')
       and ig_container_id is null
    returning instagram_enabled into v_instagram;
    if not found then
      raise exception 'post_locked';
    end if;
    -- The row lock above is the one finish_slide_edit takes, so a revision cannot land between this check and the swap.
    if exists (
      select 1 from public.slide_edit_jobs
       where post_id = v_id and asset_id is not null and status in ('pending', 'running')
    ) then
      raise exception 'edit_in_progress';
    end if;
    delete from public.post_media where post_id = v_id;
  end if;

  if p_status = 'scheduled' and v_instagram and coalesce(cardinality(p_asset_ids), 0) = 0 then
    raise exception 'invalid_media';
  end if;
  if p_status = 'scheduled' and not exists (
    select 1
      from public.posts p
      join public.instagram_connections c on c.user_id = p.user_id and c.instagram_user_id = p.account_id
     where p.id = v_id
  ) then
    raise exception 'wrong_account';
  end if;

  insert into public.post_media (post_id, asset_id, position)
  select v_id, media.asset_id, media.ordinality - 1
    from unnest(p_asset_ids) with ordinality as media (asset_id, ordinality);

  return v_id;
end;
$$;

revoke execute on function public.enqueue_slide_edit(uuid,text,uuid,uuid,uuid,jsonb), public.retry_slide_edit(uuid,text,uuid),
  public.claim_slide_edit() from public, anon, authenticated;
grant execute on function public.enqueue_slide_edit(uuid,text,uuid,uuid,uuid,jsonb), public.retry_slide_edit(uuid,text,uuid),
  public.claim_slide_edit() to service_role;

notify pgrst, 'reload schema';
