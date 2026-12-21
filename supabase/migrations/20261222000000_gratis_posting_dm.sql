-- The free plan (owner's decision of 2026-12-22): 3 automatic posts, and DM and Auto DM for free. The worker's look
-- at DMs and comments no longer needs a paid plan; an account without one and without an active rule is still
-- looked at only while its DM tab is open.

-- As 20261219020000, with an active rule enough to be looked at.
create or replace function public.claim_dm_poll()
returns table (user_id uuid, watched boolean)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_user_id uuid;
  v_watched boolean;
begin
  select c.user_id, w.watched into v_user_id, v_watched
    from public.instagram_connections c
    cross join lateral (select coalesce(c.dms_watched_at > now() - interval '15 seconds', false) as watched) w
    cross join lateral (select exists (
      select 1 from public.auto_dm_rules r
       where r.user_id = c.user_id and r.account_id = c.instagram_user_id and r.is_active
    ) as ruled) a
    cross join lateral (
      select c.dms_polled_at + case when w.watched or a.ruled then interval '3 seconds' else interval '1 minute' end as due_at
    ) d
   where c.status = 'active'
     and 'instagram_business_manage_messages' = any (c.scopes)
     and (d.due_at is null or d.due_at < now())
     and (w.watched or a.ruled or exists (
       select 1 from public.payments p
        where p.user_id = c.user_id and p.status = 'paid' and p.period_start <= now() and p.period_end > now()
     ))
   order by d.due_at nulls first
   limit 1
   for update of c skip locked;
  if v_user_id is null then
    return;
  end if;
  update public.instagram_connections c set dms_polled_at = now() where c.user_id = v_user_id;
  return query select v_user_id, v_watched;
end;
$$;

-- As 20261219020000, without the paid plan: an active rule is enough.
create or replace function public.claim_comment_poll()
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  select c.user_id into v_user_id
    from public.instagram_connections c
   where c.status = 'active'
     and c.scopes @> array['instagram_business_manage_messages', 'instagram_business_manage_comments']
     and (c.comments_polled_at is null or c.comments_polled_at < now() - interval '5 seconds')
     and exists (
       select 1 from public.auto_dm_rules r
        where r.user_id = c.user_id and r.account_id = c.instagram_user_id and r.is_active
     )
   order by c.comments_polled_at nulls first
   limit 1
   for update of c skip locked;
  if v_user_id is not null then
    update public.instagram_connections set comments_polled_at = now() where user_id = v_user_id;
  end if;
  return v_user_id;
end;
$$;

-- The free plan's automatic posts (TRIAL_LIMITS.publish): the worker counts them in trial_usage as task 'publish'
-- through reserve_trial_use / release_trial_use. As 20261123000000, with that count for the meter and the paywall.
create or replace function public.trial_status(p_user uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'content_limit', public.trial_content_allowance(p_user) / 3,
    'content_used', least(public.trial_credits_used(p_user), public.trial_content_allowance(p_user)) / 3,
    'chat_used', coalesce((
      select used from public.sigap_daily_usage where user_id = p_user and day = '1970-01-01'::date and task = 'chat'
    ), 0),
    'revision_used', coalesce((select used from public.trial_usage where user_id = p_user and task = 'revision'), 0),
    'publish_used', coalesce((select used from public.trial_usage where user_id = p_user and task = 'publish'), 0),
    'connected', public.trial_content_allowance(p_user) > 6
  );
$$;
