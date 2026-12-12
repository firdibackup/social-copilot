-- Cari ide runs in the background. A click becomes a job; the worker finds the ideas and stores them, so they arrive
-- even when the owner closes the tab or leaves the page (a search takes 30 to 90 seconds).
create table public.idea_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  -- The brand's content language, captured at the click: the worker has no request to read it from.
  language text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  -- What the owner reads when the search failed.
  error text,
  attempts integer not null default 0,
  -- Refreshed while the worker works on it: a job whose worker died is taken again.
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
-- One search per account at a time: a second click joins the one already going.
create unique index idea_jobs_one_active on public.idea_jobs (user_id, account_id) where status in ('pending', 'running');
create index idea_jobs_queue on public.idea_jobs (created_at) where status in ('pending', 'running');
create index idea_jobs_user on public.idea_jobs (user_id);
alter table public.idea_jobs enable row level security;
revoke all on public.idea_jobs from anon, authenticated;
grant all on public.idea_jobs to service_role;

-- The next job: the oldest waiting one, or one whose worker stopped sending signs of life. A job already tried twice
-- fails instead, so a search that crashes the worker cannot loop.
create function public.claim_idea_job() returns setof public.idea_jobs
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  update public.idea_jobs set status = 'failed', error = 'Pencarian ide terhenti. Coba lagi.', finished_at = now()
    where status = 'running' and claimed_at < now() - interval '90 seconds' and attempts >= 2;
  select j.id into v_id from public.idea_jobs j
    where j.status = 'pending' or (j.status = 'running' and j.claimed_at < now() - interval '90 seconds' and j.attempts < 2)
    order by j.created_at
    for update skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.idea_jobs set status = 'running', claimed_at = now(), attempts = attempts + 1
    where id = v_id returning *;
end $$;

revoke execute on function public.claim_idea_job() from public, anon, authenticated;
grant execute on function public.claim_idea_job() to service_role;
