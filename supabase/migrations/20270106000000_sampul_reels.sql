-- The cover of a video, made from a template beside the document: {path, slug, words, picture, brand, by}. Null shows a
-- frame of the video, as before. Its file goes with the project, and the sweep knows it is in use.
alter table public.video_projects add column if not exists cover jsonb;

create or replace function public.video_lost_objects(p_limit integer)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
    where o.bucket_id = 'video' and o.created_at < now() - interval '1 day'
      and o.name not like 'library/%'
      and not exists (select 1 from public.video_assets a where o.name in (a.raw_path, a.storage_path, a.proxy_path, a.poster_path))
      and not exists (select 1 from public.video_projects p where o.name in (p.render->>'path', p.render->>'coverPath', p.cover->>'path'))
      and not exists (select 1 from public.post_videos v where v.storage_path = o.name)
    order by o.created_at limit p_limit;
$$;

create or replace function public.delete_video_project(p_user_id uuid, p_account_id text, p_id uuid)
returns text[] language plpgsql set search_path = '' as $$
declare v_render jsonb; v_cover jsonb;
begin
  select render, cover into v_render, v_cover from public.video_projects
    where id = p_id and user_id = p_user_id and account_id = p_account_id for update;
  if not found then raise exception 'project_not_found'; end if;
  -- Waits for the worker or another tab, which also hold these rows while they change the status.
  perform 1 from public.posts p join public.post_videos v on v.post_id = p.id
    where v.project_id = p_id and p.status in ('scheduled', 'publishing') order by p.id for update of p;
  if exists (select 1 from public.posts p join public.post_videos v on v.post_id = p.id where v.project_id = p_id and p.status = 'publishing') then
    raise exception 'post_publishing';
  end if;
  update public.posts p set status = 'cancelled', next_attempt_at = null, updated_at = now()
    from public.post_videos v where v.post_id = p.id and v.project_id = p_id and p.status = 'scheduled';
  delete from public.video_projects where id = p_id;
  return array(select path from unnest(array[v_render->>'path', v_render->>'coverPath', v_cover->>'path']) as f (path)
    where path is not null and not exists (select 1 from public.post_videos v where v.storage_path = path));
end $$;

revoke execute on function public.delete_video_project(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.delete_video_project(uuid, text, uuid) to service_role;
