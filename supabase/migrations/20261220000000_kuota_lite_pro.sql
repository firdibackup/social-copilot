-- Owner's decision of 2026-12-20: Lite shows ±18 posts a month and Pro ±20, instead of ±5 and ±7. The number on the
-- cards is the quota divided by a 5-slide post with Pisah ajaib (353 credits), so the quota itself grows: Lite
-- 2,100 → 6,400 credits, Pro 2,500 → 7,100. Payments keep the plan as bought (snapshot.plan): a running term doesn't
-- change. Idempotent.
update public.billing_catalog
set version = version + 1, updated_at = now(),
    config = jsonb_set(config, '{plans}', (
      select jsonb_agg(case plan->>'id'
        when 'lite' then plan || '{"credits":6400}'::jsonb
        when 'pro' then plan || '{"credits":7100}'::jsonb
        else plan end order by ord)
      from jsonb_array_elements(config->'plans') with ordinality as p(plan, ord)
    ))
where id and exists (
  select 1 from jsonb_array_elements(config->'plans') plan
  where (plan->>'id' = 'lite' and plan->'credits' is distinct from '6400'::jsonb)
     or (plan->>'id' = 'pro' and plan->'credits' is distinct from '7100'::jsonb)
);
