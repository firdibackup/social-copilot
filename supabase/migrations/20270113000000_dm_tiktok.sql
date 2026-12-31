-- DM and Auto DM for TikTok. Runs before the site and the worker are deployed: both read the new columns.

-- 1. The TikTok login that reads and answers DMs. It belongs to another TikTok app (TikTok API for Business) than the
-- one that posts (tiktok_connections), with its own tokens.
create table public.tiktok_dm_connections (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  account_id         text not null,
  open_id            text not null unique,
  display_name       text not null,
  access_token_enc   text not null,
  refresh_token_enc  text not null,
  scopes             text[] not null default '{}',
  token_expires_at   timestamptz not null,
  refresh_expires_at timestamptz not null,
  refreshing_at      timestamptz,
  status             text not null default 'active' check (status in ('active', 'needs_reconnect')),
  connected_at       timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.tiktok_dm_connections enable row level security;
revoke all on public.tiktok_dm_connections from anon, authenticated;

-- 2. TikTok conversations sit in the same inbox. igsid holds the customer's TikTok id; replies go to thread_id,
-- TikTok's id of the conversation.
alter table public.dm_conversations
  add column platform text not null default 'instagram' check (platform in ('instagram', 'tiktok')),
  add column thread_id text;

alter table public.auto_dm_rules
  add column platform text not null default 'instagram' check (platform in ('instagram', 'tiktok'));

-- 3. record_dm_message plus what TikTok's webhook knows. In one transaction, so a TikTok conversation is never shown,
-- or answered, as an Instagram one.
create function public.record_tiktok_message(
  p_user_id       uuid,
  p_mid           text,
  p_person_id     text,
  p_thread_id     text,
  p_username      text,
  p_from_customer boolean,
  p_text          text,
  p_sent_at       timestamptz
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_new boolean;
begin
  v_new := public.record_dm_message(p_user_id, p_mid, p_person_id, p_from_customer, p_text, p_sent_at);
  update public.dm_conversations
     set platform  = 'tiktok',
         thread_id = coalesce(p_thread_id, thread_id),
         username  = coalesce(p_username, username)
   where user_id = p_user_id and igsid = p_person_id;
  return v_new;
end;
$$;

revoke execute on function public.record_tiktok_message(uuid, text, text, text, text, boolean, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_tiktok_message(uuid, text, text, text, text, boolean, text, timestamptz)
  to service_role;

-- 4. Rules for TikTok don't make the worker ask Instagram more often. Otherwise unchanged since 20261222000000.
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
         and r.platform = 'instagram'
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
          and r.platform = 'instagram'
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

-- 5. Putuskan also ends the TikTok DM login. Otherwise unchanged since 20270112000000.
create or replace function public.disconnect_instagram(p_user_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_account text;
  v_drafted integer := 0;
begin
  select instagram_user_id into v_account from public.instagram_connections where user_id = p_user_id for update;
  if v_account is not null then
    v_drafted := public.draft_scheduled_posts(p_user_id, v_account);
  end if;
  delete from public.instagram_connections where user_id = p_user_id;
  delete from public.facebook_connections where user_id = p_user_id;
  delete from public.threads_connections where user_id = p_user_id;
  delete from public.tiktok_connections where user_id = p_user_id;
  delete from public.tiktok_dm_connections where user_id = p_user_id;
  -- A version still waiting after its post went out; the drafted posts' own are disarmed by arm_tiktok.
  update public.post_tiktok set due_at = null, next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status = 'pending';
  return v_drafted;
end;
$$;
