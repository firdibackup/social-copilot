-- Pisah ajaib made ahead: once the worker has drawn a slide of a new post, it also splits it into layers (text,
-- pictures, main object) in the background, so Pisah ajaib opens the editor at once. One row per slide image; the
-- worker charges the magic_layers price when it runs (refunded when it fails) and skips a trial or an empty quota.
create table public.slide_layer_jobs (
  asset_id   uuid primary key references public.assets (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  post_id    uuid not null references public.posts (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'running', 'ready', 'failed', 'skipped')),
  attempts   int not null default 0,
  error      text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index slide_layer_jobs_queue on public.slide_layer_jobs (created_at) where status in ('pending', 'running');
alter table public.slide_layer_jobs enable row level security;
revoke all on public.slide_layer_jobs from anon, authenticated;
grant all on public.slide_layer_jobs to service_role;

-- The next slide to split: the oldest waiting one, or one whose worker stopped (a split takes about a minute).
-- One already tried twice fails instead.
create function public.claim_slide_layer_job() returns setof public.slide_layer_jobs
language plpgsql set search_path = '' as $$
declare v_asset uuid;
begin
  update public.slide_layer_jobs set status = 'failed', error = 'Gagal dua kali.', updated_at = now()
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 2;
  select j.asset_id into v_asset from public.slide_layer_jobs j
    where j.status = 'pending' or (j.status = 'running' and j.claimed_at < now() - interval '10 minutes' and j.attempts < 2)
    order by j.created_at
    for update skip locked limit 1;
  if v_asset is null then return; end if;
  return query update public.slide_layer_jobs
    set status = 'running', claimed_at = now(), attempts = attempts + 1, updated_at = now()
    where asset_id = v_asset returning *;
end $$;
revoke execute on function public.claim_slide_layer_job() from public, anon, authenticated;
grant execute on function public.claim_slide_layer_job() to service_role;

-- finish_magic_layers without an edit job: a background split must not hold the post the way a running edit does
-- (Mimo's scheduling waits for running edits). Same checks otherwise; a slide the owner layered meanwhile wins.
create function public.finish_auto_layers(p_user_id uuid, p_post_id uuid, p_asset_id uuid,
  p_base_asset_id uuid, p_doc jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.posts
    where id = p_post_id and user_id = p_user_id
      and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null
    for update;
  if not found then raise exception 'post_locked'; end if;
  if not exists (select 1 from public.post_media where post_id = p_post_id and asset_id = p_asset_id) then
    raise exception 'slide_not_found';
  end if;
  if not exists (select 1 from public.assets where id = p_base_asset_id and user_id = p_user_id) then
    raise exception 'invalid_media';
  end if;
  insert into public.slide_layers (asset_id, user_id, base_asset_id, original_asset_id, doc)
    values (p_asset_id, p_user_id, p_base_asset_id, p_asset_id, p_doc)
    on conflict (asset_id) do nothing;
  if not found then raise exception 'layers_exist'; end if;
end $$;
revoke execute on function public.finish_auto_layers(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.finish_auto_layers(uuid, uuid, uuid, uuid, jsonb) to service_role;
