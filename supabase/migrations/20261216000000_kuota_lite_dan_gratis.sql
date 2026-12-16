-- Owner's decision of 2026-12-16: twice the AI quota for Lite, Pro kept at twice Lite, and a smaller free trial.

-- The catalog: Lite 2,100 → 4,200 credits (a 5-slide Desain AI post costs 353: about 11 a month instead of 5), Pro
-- 2,500 → 8,400. Payments keep the plan as bought (snapshot.plan), so a running term doesn't change. Idempotent.
update public.billing_catalog
set version = version + 1, updated_at = now(),
    config = jsonb_set(config, '{plans}', (
      select jsonb_agg(case plan->>'id'
        when 'lite' then plan || '{"credits":4200}'::jsonb
        when 'pro' then plan || '{"credits":8400}'::jsonb
        else plan end order by ord)
      from jsonb_array_elements(config->'plans') with ordinality as p(plan, ord)
    ))
where id and exists (
  select 1 from jsonb_array_elements(config->'plans') plan
  where (plan->>'id' = 'lite' and plan->'credits' is distinct from '4200'::jsonb)
     or (plan->>'id' = 'pro' and plan->'credits' is distinct from '8400'::jsonb)
);

-- The trial: 3 credits, which is one carousel, and one more carousel after the Instagram login
-- (TRIAL_CONTENTS and TRIAL_CONTENTS_CONNECTED in src/lib/billing-options.ts).
create or replace function public.trial_content_allowance(p_user uuid)
returns integer language sql stable set search_path = '' as $$
  select 3 * (1 + case when exists (
    select 1 from public.instagram_connections c where c.user_id = p_user and c.instagram_user_id not like 'pra-%'
  ) then 1 else 0 end);
$$;

-- As before, with 'connected' following the smaller allowance.
create or replace function public.trial_status(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'content_limit', public.trial_content_allowance(p_user) / 3,
    'content_used', least(public.trial_credits_used(p_user), public.trial_content_allowance(p_user)) / 3,
    'chat_used', coalesce((
      select used from public.sigap_daily_usage where user_id = p_user and day = '1970-01-01'::date and task = 'chat'
    ), 0),
    'revision_used', coalesce((select used from public.trial_usage where user_id = p_user and task = 'revision'), 0),
    'connected', public.trial_content_allowance(p_user) > 3
  );
$$;
