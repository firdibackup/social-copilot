-- The picture the owner attached when an idea was made, kept with the idea, so the script, every rewrite of it and the
-- content made from it read the same one. role: what it is for, once the owner said so: 'show' (a photo on a slide),
-- 'design' (the look of every slide), 'read' (only its facts); null while nobody did.
alter table public.content_ideas
  add column attachment jsonb check (
    attachment is null or (
      jsonb_typeof(attachment) = 'object'
      and attachment ->> 'path' ~ '^[0-9a-f-]{36}/lampiran/[0-9a-f-]{36}\.jpg$'
      and split_part(attachment ->> 'path', '/', 1) = user_id::text
      and coalesce(attachment ->> 'role', 'show') in ('show', 'design', 'read')
    )
  );

-- As in 20261025020000_sigap_bulk.sql; the content made right after its script now gets the idea's picture and language.
create or replace function public.finish_script_job(p_post_id uuid, p_lease uuid, p_script jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_job public.content_jobs;
  v_attachment jsonb;
begin
  select * into v_job from public.content_jobs
   where post_id = p_post_id and lease = p_lease and status = 'running' and kind = 'script' for update;
  if not found then
    raise exception 'job_not_claimed';
  end if;
  update public.content_ideas set script = p_script
   where id = v_job.idea_id and user_id = v_job.user_id and account_id = v_job.account_id
   returning attachment into v_attachment;
  if not found then
    raise exception 'idea_not_found';
  end if;
  if jsonb_typeof(v_job.payload -> 'auto' -> 'request') = 'object' then
    update public.content_jobs
       set kind = 'content', status = 'pending', attempts = 0, lease = null, error = null,
           payload = jsonb_build_object(
             'request', (v_job.payload -> 'auto' -> 'request') || jsonb_build_object('slides', jsonb_array_length(p_script)),
             'script', p_script,
             'language', v_job.payload -> 'language',
             'attachmentPath', v_attachment ->> 'path',
             'attachmentRole', v_attachment ->> 'role'
           )
     where post_id = p_post_id;
  else
    update public.content_jobs set status = 'ready', lease = null, error = null where post_id = p_post_id;
  end if;
end;
$$;
