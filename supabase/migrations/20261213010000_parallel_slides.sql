-- Slides of one post are made in two waves instead of one at a time.
-- Only inner slides depend on another slide: they copy the look of the post's first inner slide that is ready
-- (innerSiblingImage). Cover and CTA follow only their own reference. So the cover, the CTA and the first inner slide
-- start together, and the other inner slides start together as soon as one inner slide is ready. If the first inner
-- slide fails, the next one takes its place, so the rest still have a slide to follow.
-- Among the slides that may start, the post with the fewest slides in progress goes first, so one long carousel
-- does not hold every worker slot while another owner waits.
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
    order by coalesce(paid.tier, 2),
      (select count(*) from public.post_slides g where g.post_id = s.post_id and g.id <> s.id
        and g.status = 'generating' and g.claimed_at >= now() - interval '5 minutes'),
      coalesce(s.next_attempt_at, s.created_at), s.position
    limit 1 for update of s skip locked
  ) returning *;
$$;

revoke execute on function public.claim_next_slide() from public, anon, authenticated;
grant execute on function public.claim_next_slide() to service_role;
