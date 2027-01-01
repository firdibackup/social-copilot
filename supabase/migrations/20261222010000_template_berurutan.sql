-- Template mode (src/lib/template-system.ts) draws a carousel in order: slide 2 onwards gets the finished cover and
-- the slide just before it. claim_next_slide from 20261213010000_parallel_slides.sql, plus one condition: a slide
-- whose headline carries template slots ("[sistem] …" first) starts only when no earlier slide of its post is still
-- pending or generating. A failed earlier slide does not hold it back. Other posts keep their two waves.
create or replace function public.claim_next_slide()
returns setof public.post_slides language sql set search_path = '' as $$
  update public.post_slides set status = 'generating', lease = gen_random_uuid(), claimed_at = now(),
    attempt_count = attempt_count + 1, updated_at = now()
  where id = (
    select s.id from public.post_slides s
    left join lateral (
      -- Legacy plans have no id: still paid, so Pro's tier.
      select case when coalesce(p.entitlement_plan, p.snapshot->'plan')->>'id' = 'lite' then 1 else 0 end as tier
      from public.payments p
      where p.user_id = s.user_id and p.status = 'paid' and p.period_start <= now() and p.period_end > now()
      order by p.period_start limit 1
    ) paid on true
    where ((s.status = 'pending' and coalesce(s.next_attempt_at, s.created_at) <= now())
      or (s.status = 'generating' and s.claimed_at < now() - interval '5 minutes'))
    and not (
      s.role = 'isi'
      and not exists (
        select 1 from public.post_slides r where r.post_id = s.post_id and r.role = 'isi' and r.status = 'ready'
      )
      and exists (
        select 1 from public.post_slides e where e.post_id = s.post_id and e.role = 'isi' and e.position < s.position
          and e.status in ('pending', 'generating')
      )
    )
    -- A template slide (its headline starts with "[sistem] ") waits for every earlier slide of its post, because it
    -- is drawn from the cover and the slide just before it.
    and not (
      s.position > 0 and s.headline ~ '^\[[a-z_]+\] '
      and exists (
        select 1 from public.post_slides e where e.post_id = s.post_id and e.position < s.position
          and e.status in ('pending', 'generating')
      )
    )
    order by coalesce(paid.tier, 2),
      (select count(*) from public.post_slides g where g.post_id = s.post_id and g.id <> s.id
        and g.status = 'generating' and g.claimed_at >= now() - interval '5 minutes'),
      coalesce(s.next_attempt_at, s.created_at), s.position
    limit 1 for update of s skip locked
  ) returning *;
$$;

revoke execute on function public.claim_next_slide() from public, anon, authenticated;
grant execute on function public.claim_next_slide() to service_role;
