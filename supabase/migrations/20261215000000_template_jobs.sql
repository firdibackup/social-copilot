-- Template Carousely in the worker: a content job whose payload has `template` is filled, its photos found or drawn,
-- and its pages rendered by the worker's template loop (claim_template_job), so the owner may leave the page.
-- claim_content_job (the Desain AI loop) leaves those jobs alone; a worker without the template loop never takes one.

create or replace function public.claim_content_job() returns setof public.content_jobs
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  update public.content_jobs set status = 'failed', error = 'Proses terhenti berulang kali. Klik Coba lagi.', lease = null
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 3;
  select j.post_id into v_id from public.content_jobs j
    left join lateral (
      -- Legacy plans have no id: still paid, so Pro's tier.
      select case when coalesce(p.entitlement_plan, p.snapshot->'plan')->>'id' = 'lite' then 1 else 0 end as tier
      from public.payments p
      where p.user_id = j.user_id and p.status = 'paid' and p.period_start <= now() and p.period_end > now()
      order by p.period_start limit 1
    ) paid on true
    where (j.status = 'pending' or (j.status = 'running' and j.claimed_at < now() - interval '10 minutes' and j.attempts < 3))
      and not (j.kind = 'content' and j.payload ? 'template')
    order by coalesce(paid.tier, 2), j.created_at
    for update of j skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.content_jobs set status = 'running', lease = gen_random_uuid(),
    claimed_at = now(), attempts = attempts + 1 where post_id = v_id returning *;
end $$;

create or replace function public.claim_template_job() returns setof public.content_jobs
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  update public.content_jobs set status = 'failed', error = 'Proses terhenti berulang kali. Klik Coba lagi.', lease = null
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 3
      and kind = 'content' and payload ? 'template';
  select j.post_id into v_id from public.content_jobs j
    where (j.status = 'pending' or (j.status = 'running' and j.claimed_at < now() - interval '10 minutes' and j.attempts < 3))
      and j.kind = 'content' and j.payload ? 'template'
    order by j.created_at
    for update of j skip locked limit 1;
  if v_id is null then return; end if;
  return query update public.content_jobs set status = 'running', lease = gen_random_uuid(),
    claimed_at = now(), attempts = attempts + 1 where post_id = v_id returning *;
end $$;
revoke execute on function public.claim_template_job() from public, anon, authenticated;
grant execute on function public.claim_template_job() to service_role;
