-- Components an account keeps to use in any of its videos: several items of the video editor made one.
create table public.video_components (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text,
  name text not null check (char_length(name) between 1 and 60),
  media jsonb not null,
  created_at timestamptz not null default now()
);
create index video_components_owner on public.video_components (user_id, account_id, created_at desc);
create trigger stamp_account before insert on public.video_components for each row execute function public.stamp_account();
alter table public.video_components enable row level security;
revoke all on public.video_components from anon, authenticated;
grant select, insert, update, delete on public.video_components to service_role;

-- What a kept component shows is held the way a project holds it, so no sweep and no delete button takes it.
alter table public.video_project_media alter column project_id drop not null;
alter table public.video_project_media add column component_id uuid references public.video_components (id) on delete cascade;
alter table public.video_project_media add constraint video_project_media_holder check (num_nonnulls(project_id, component_id) = 1);
create unique index video_project_media_component_asset on public.video_project_media (component_id, asset_id);
create unique index video_project_media_component_video on public.video_project_media (component_id, video_asset_id);

-- Every file has to be the owner's own photo or a ready file of theirs, as in link_video_media.
create function public.save_video_component(p_user_id uuid, p_account_id text, p_name text, p_component jsonb, p_media uuid[])
returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  -- Two clicks at once must not pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':video_components', 0));
  if (select count(*) from public.video_components where user_id = p_user_id) >= 100 then raise exception 'too_many_components'; end if;
  if exists (select 1 from unnest(p_media) as m (id)
    where not exists (select 1 from public.assets a where a.id = m.id and a.user_id = p_user_id)
      and not exists (select 1 from public.video_assets v where v.id = m.id and v.user_id = p_user_id and v.status = 'ready')) then
    raise exception 'invalid_media';
  end if;
  insert into public.video_components (user_id, account_id, name, media)
    values (p_user_id, p_account_id, p_name, p_component) returning id into v_id;
  insert into public.video_project_media (component_id, asset_id)
    select v_id, a.id from public.assets a where a.id = any(p_media) and a.user_id = p_user_id;
  insert into public.video_project_media (component_id, video_asset_id)
    select v_id, v.id from public.video_assets v where v.id = any(p_media) and v.user_id = p_user_id;
  return v_id;
end $$;
revoke execute on function public.save_video_component(uuid, text, text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.save_video_component(uuid, text, text, jsonb, uuid[]) to service_role;

-- As in 20270104000000, and a file a kept component shows is not only this project's.
create or replace function public.video_trial_expired(p_days integer, p_limit integer)
returns table (id uuid, user_id uuid, account_id text, asset_ids uuid[]) language sql stable set search_path = '' as $$
  select p.id, p.user_id, p.account_id, array(
      select m.video_asset_id from public.video_project_media m where m.project_id = p.id
        and not exists (select 1 from public.video_project_media o where o.video_asset_id = m.video_asset_id and o.project_id is distinct from p.id))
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
revoke execute on function public.video_trial_expired(integer, integer) from public, anon, authenticated;
grant execute on function public.video_trial_expired(integer, integer) to service_role;

-- Deleting a user: what holds their files goes first, as with their posts (20261016040000). A project did not until now,
-- so the photo in a user's project could stop the deletion.
create or replace function public.delete_user_posts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.posts where user_id = old.id;
  delete from public.video_projects where user_id = old.id;
  delete from public.video_components where user_id = old.id;
  return old;
end;
$$;
