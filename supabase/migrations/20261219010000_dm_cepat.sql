-- The worker looks for new DMs itself, since Meta's webhook can stay silent: every 3 seconds while the owner has the
-- DM tab open (the page renews dms_watched_at), every minute otherwise. dms_polled_at is when the last look started.
alter table public.instagram_connections
  add column dms_watched_at timestamptz,
  add column dms_polled_at  timestamptz;

-- Connections that may read DMs: those whose owner has an active plan, as the webhook does, and any being watched.
create function public.claim_dm_poll()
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
   where c.status = 'active'
     and 'instagram_business_manage_messages' = any (c.scopes)
     and (c.dms_polled_at is null
          or c.dms_polled_at < now() - case when w.watched then interval '3 seconds' else interval '1 minute' end)
     and (w.watched or exists (
       select 1 from public.payments p
        where p.user_id = c.user_id and p.status = 'paid' and p.period_start <= now() and p.period_end > now()
     ))
   order by w.watched desc, c.dms_polled_at nulls first
   limit 1
   for update of c skip locked;
  if v_user_id is null then
    return;
  end if;
  update public.instagram_connections c set dms_polled_at = now() where c.user_id = v_user_id;
  return query select v_user_id, v_watched;
end;
$$;

revoke execute on function public.claim_dm_poll() from public, anon, authenticated;
grant execute on function public.claim_dm_poll() to service_role;
