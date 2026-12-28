-- Deletes a video project. A Reels of it that still waits on the schedule is cancelled in the same step, so a deleted
-- video never goes out; one that is on its way to Instagram stops the deletion. Drafts and published posts stay.
-- Answers the files of its render, except one a post still holds: the sweep takes that once the post is gone.
create function public.delete_video_project(p_user_id uuid, p_account_id text, p_id uuid)
returns text[] language plpgsql set search_path = '' as $$
declare v_render jsonb;
begin
  select render into v_render from public.video_projects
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
  return array(select path from unnest(array[v_render->>'path', v_render->>'coverPath']) as f (path)
    where path is not null and not exists (select 1 from public.post_videos v where v.storage_path = path));
end $$;

revoke execute on function public.delete_video_project(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.delete_video_project(uuid, text, uuid) to service_role;
