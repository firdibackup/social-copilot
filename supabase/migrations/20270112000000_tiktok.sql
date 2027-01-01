-- TikTok as one more target of a post, next to Instagram, Story and Threads: the owner's connected account and, per
-- post, what they chose in TikTok's own terms (title, who may see it, comments, commercial content).

-- 1. One TikTok account per user, for the Instagram account (brand) connected with it. Access tokens live 2 hours and
-- every refresh replaces the refresh token too, so refreshing_at lets one process at a time do it.
create table public.tiktok_connections (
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

alter table public.tiktok_connections enable row level security;
revoke all on public.tiktok_connections from anon, authenticated;

-- 2. A post's TikTok version. sent_at is set right before TikTok is asked and publish_id is what it answered: with
-- either of them the post may already be on TikTok, so it is never sent again on its own.
create table public.post_tiktok (
  post_id         uuid primary key references public.posts (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  enabled         boolean not null default true,
  title           text not null default '' check (char_length(title) <= 90),
  privacy_level   text not null check (privacy_level in
                    ('PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY')),
  allow_comment   boolean not null default false,
  brand_organic   boolean not null default false,
  brand_content   boolean not null default false,
  is_aigc         boolean not null default false,
  status          text not null default 'pending' check (status in ('pending', 'publishing', 'published', 'failed')),
  due_at          timestamptz,
  attempt_count   smallint not null default 0,
  next_attempt_at timestamptz,
  locked_at       timestamptz,
  last_error      text,
  sent_at         timestamptz,
  publish_id      text,
  permalink       text,
  published_at    timestamptz,
  updated_at      timestamptz not null default now(),
  -- TikTok refuses a paid partnership only its maker can see.
  check (not (brand_content and privacy_level = 'SELF_ONLY'))
);

create index post_tiktok_due_idx on public.post_tiktok (coalesce(next_attempt_at, due_at))
  where enabled and status in ('pending', 'publishing');

alter table public.post_tiktok enable row level security;
revoke all on public.post_tiktok from anon, authenticated;

-- 3. The post's schedule is TikTok's too (the same rules as arm_threads).
create function public.arm_tiktok()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'scheduled'
     and old.status <> 'publishing'
     and (old.status <> 'scheduled' or old.scheduled_at is distinct from new.scheduled_at) then
    update public.post_tiktok
       set due_at = new.scheduled_at,
           status = 'pending',
           attempt_count = case when status = 'failed' then 0 else attempt_count end,
           next_attempt_at = null,
           last_error = case when status = 'failed' then null else last_error end,
           updated_at = now()
     where post_id = new.id and status in ('pending', 'failed');
  elsif new.status in ('draft', 'cancelled') then
    update public.post_tiktok
       set due_at = null, next_attempt_at = null, updated_at = now()
     where post_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;

create trigger arm_tiktok
  after update of status, scheduled_at on public.posts
  for each row
  when (old.status is distinct from new.status or old.scheduled_at is distinct from new.scheduled_at)
  execute function public.arm_tiktok();

-- 4. Saves the owner's choice. A scheduled post's version waits for that schedule; with p_now, a post that is already
-- out goes to TikTok now. Going now is also Coba lagi: it drops sent_at (the owner has looked), but keeps publish_id,
-- so the worker asks TikTok about that one first.
create function public.save_post_tiktok(
  p_user_id       uuid,
  p_post_id       uuid,
  p_title         text,
  p_privacy_level text,
  p_allow_comment boolean,
  p_brand_organic boolean,
  p_brand_content boolean,
  p_is_aigc       boolean,
  p_now           boolean
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_post public.posts;
  v_due timestamptz;
begin
  select * into v_post from public.posts where id = p_post_id and user_id = p_user_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.post_videos where post_id = p_post_id) then
    raise exception 'tiktok_video';
  end if;
  if exists (
    select 1 from public.post_tiktok where post_id = p_post_id and status in ('publishing', 'published')
  ) then
    raise exception 'tiktok_locked';
  end if;
  if p_now and v_post.status <> 'published' then
    raise exception 'tiktok_not_out';
  end if;
  if (p_now or v_post.status in ('scheduled', 'publishing')) and not exists (select 1 from public.post_media where post_id = p_post_id) then
    raise exception 'tiktok_no_photo';
  end if;
  v_due := case when p_now then now() when v_post.status in ('scheduled', 'publishing') then v_post.scheduled_at end;

  insert into public.post_tiktok (post_id, user_id, title, privacy_level, allow_comment, brand_organic, brand_content,
                                  is_aigc, due_at)
  values (p_post_id, p_user_id, p_title, p_privacy_level, p_allow_comment, p_brand_organic, p_brand_content,
          p_is_aigc, v_due)
  on conflict (post_id) do update
     set enabled = true, title = excluded.title, privacy_level = excluded.privacy_level,
         allow_comment = excluded.allow_comment, brand_organic = excluded.brand_organic,
         brand_content = excluded.brand_content, is_aigc = excluded.is_aigc,
         status = 'pending', due_at = excluded.due_at, attempt_count = 0, next_attempt_at = null, last_error = null,
         sent_at = case when p_now then null else public.post_tiktok.sent_at end, updated_at = now();
end;
$$;

-- Hands one due TikTok version to a worker, like claim_due_threads.
create function public.claim_due_tiktok()
returns table (
  post_id uuid, user_id uuid, account_id text, caption text, title text, privacy_level text, allow_comment boolean,
  brand_organic boolean, brand_content boolean, is_aigc boolean, due_at timestamptz, attempt_count smallint,
  sent_at timestamptz, publish_id text
)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_post uuid;
begin
  select t.post_id into v_post
    from public.post_tiktok t
   where t.enabled
     and ((t.status = 'pending' and t.due_at is not null and coalesce(t.next_attempt_at, t.due_at) <= now())
       or (t.status = 'publishing' and t.locked_at < now() - interval '10 minutes'))
   order by coalesce(t.next_attempt_at, t.due_at)
   limit 1
   for update of t skip locked;
  if v_post is null then
    return;
  end if;

  update public.post_tiktok t
     set status = 'publishing', locked_at = now(), attempt_count = t.attempt_count + 1, updated_at = now()
   where t.post_id = v_post;

  return query
    select t.post_id, t.user_id, p.account_id, p.caption, t.title, t.privacy_level, t.allow_comment, t.brand_organic,
           t.brand_content, t.is_aigc, t.due_at, t.attempt_count, t.sent_at, t.publish_id
      from public.post_tiktok t
      join public.posts p on p.id = t.post_id
     where t.post_id = v_post;
end;
$$;

-- Ends an attempt: published, failed, or pending again at p_next_attempt_at. p_clear_sent: TikTok said it did not go out.
create function public.settle_tiktok(
  p_post_id         uuid,
  p_status          text,
  p_error           text,
  p_next_attempt_at timestamptz,
  p_permalink       text,
  p_clear_sent      boolean
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_status not in ('pending', 'published', 'failed') then
    raise exception 'invalid_status';
  end if;
  update public.post_tiktok
     set status = p_status, locked_at = null, next_attempt_at = p_next_attempt_at, last_error = p_error,
         permalink = coalesce(p_permalink, permalink),
         sent_at = case when p_clear_sent then null else sent_at end,
         publish_id = case when p_clear_sent then null else publish_id end,
         published_at = case when p_status = 'published' then now() else published_at end,
         updated_at = now()
   where post_id = p_post_id;
end;
$$;

-- 5. Disconnecting Instagram, and with it archiving an account, frees the TikTok account as it frees Threads'.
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
  -- A version still waiting after its post went out; the drafted posts' own are disarmed by arm_tiktok.
  update public.post_tiktok set due_at = null, next_attempt_at = null, updated_at = now()
   where user_id = p_user_id and status = 'pending';
  return v_drafted;
end;
$$;

revoke execute on function public.arm_tiktok() from public, anon, authenticated;
revoke execute on function public.save_post_tiktok(uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.claim_due_tiktok() from public, anon, authenticated;
revoke execute on function public.settle_tiktok(uuid, text, text, timestamptz, text, boolean) from public, anon, authenticated;
revoke execute on function public.disconnect_instagram(uuid) from public, anon, authenticated;
grant execute on function public.save_post_tiktok(uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean) to service_role;
grant execute on function public.claim_due_tiktok() to service_role;
grant execute on function public.settle_tiktok(uuid, text, text, timestamptz, text, boolean) to service_role;
grant execute on function public.disconnect_instagram(uuid) to service_role;
