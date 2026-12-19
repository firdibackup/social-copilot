-- Accounts with an active Auto DM rule get the worker's fast look at their DMs all the time, not only while the owner
-- has the DM tab open, and one at their comments, since Meta's webhook can stay silent for both.
alter table public.instagram_connections add column comments_polled_at timestamptz;

-- As 20261219010000, with the 3 seconds also for accounts with an active rule; the look that is most overdue goes first.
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
    cross join lateral (
      select c.dms_polled_at + case
        when w.watched or exists (
          select 1 from public.auto_dm_rules r
           where r.user_id = c.user_id and r.account_id = c.instagram_user_id and r.is_active
        ) then interval '3 seconds' else interval '1 minute' end as due_at
    ) d
   where c.status = 'active'
     and 'instagram_business_manage_messages' = any (c.scopes)
     and (d.due_at is null or d.due_at < now())
     and (w.watched or exists (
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

-- The next account whose new comments are due for a look: every 5 seconds, only with an active plan and rule.
create function public.claim_comment_poll()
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
     and exists (
       select 1 from public.payments p
        where p.user_id = c.user_id and p.status = 'paid' and p.period_start <= now() and p.period_end > now()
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

revoke execute on function public.claim_comment_poll() from public, anon, authenticated;
grant execute on function public.claim_comment_poll() to service_role;
