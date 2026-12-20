-- Mimo's answer shows while it is being written: the worker keeps the text so far, and the tools it has used, on the
-- job, so every follower (the open tab, or the page after a reload) reads the same state. Emptied when the job ends.
alter table public.chat_jobs
  add column partial text,
  -- [{ "name": "web_search", "done": true }], in the order Mimo first used them.
  add column steps jsonb not null default '[]'::jsonb;

-- As before, and a job that is taken again, or given up, starts without the previous worker's text and steps.
create or replace function public.claim_chat_job() returns setof public.chat_jobs
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  update public.chat_jobs set status = 'failed', payload = '{}'::jsonb, tool = null, partial = null, steps = '[]'::jsonb, finished_at = now()
    where status = 'running' and claimed_at < now() - interval '90 seconds' and attempts >= 2;
  select j.id into v_id from public.chat_jobs j
    where j.status = 'pending' or (j.status = 'running' and j.claimed_at < now() - interval '90 seconds' and j.attempts < 2)
    order by j.created_at
    for update skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.chat_jobs
    set status = 'running', claimed_at = now(), attempts = attempts + 1, tool = null, partial = null, steps = '[]'::jsonb
    where id = v_id returning *;
end $$;

notify pgrst, 'reload schema';
