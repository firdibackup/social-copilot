-- TikTok wants the text of a post to be editable before it is sent there. Null follows the post's own caption. The new
-- parameter comes last with a default, so a site from before this keeps working; the worker needs no change.
alter table public.post_tiktok
  add column caption text check (char_length(caption) <= 4000);

drop function public.save_post_tiktok(uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean);
create function public.save_post_tiktok(
  p_user_id       uuid,
  p_post_id       uuid,
  p_title         text,
  p_privacy_level text,
  p_allow_comment boolean,
  p_brand_organic boolean,
  p_brand_content boolean,
  p_is_aigc       boolean,
  p_now           boolean,
  p_allow_duet    boolean default false,
  p_allow_stitch  boolean default false,
  p_caption       text default null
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
                                  is_aigc, due_at, allow_duet, allow_stitch, caption)
  values (p_post_id, p_user_id, p_title, p_privacy_level, p_allow_comment, p_brand_organic, p_brand_content,
          p_is_aigc, v_due, p_allow_duet, p_allow_stitch, p_caption)
  on conflict (post_id) do update
     set enabled = true, title = excluded.title, privacy_level = excluded.privacy_level,
         allow_comment = excluded.allow_comment, brand_organic = excluded.brand_organic,
         brand_content = excluded.brand_content, is_aigc = excluded.is_aigc,
         allow_duet = excluded.allow_duet, allow_stitch = excluded.allow_stitch, caption = excluded.caption,
         status = 'pending', due_at = excluded.due_at, attempt_count = 0, next_attempt_at = null, last_error = null,
         sent_at = case when p_now then null else public.post_tiktok.sent_at end, updated_at = now();
end;
$$;

drop function public.claim_due_tiktok();
create function public.claim_due_tiktok()
returns table (
  post_id uuid, user_id uuid, account_id text, caption text, title text, privacy_level text, allow_comment boolean,
  brand_organic boolean, brand_content boolean, is_aigc boolean, due_at timestamptz, attempt_count smallint,
  sent_at timestamptz, publish_id text, allow_duet boolean, allow_stitch boolean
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
    select t.post_id, t.user_id, p.account_id, coalesce(t.caption, p.caption), t.title, t.privacy_level, t.allow_comment, t.brand_organic,
           t.brand_content, t.is_aigc, t.due_at, t.attempt_count, t.sent_at, t.publish_id,
           t.allow_duet, t.allow_stitch
      from public.post_tiktok t
      join public.posts p on p.id = t.post_id
     where t.post_id = v_post;
end;
$$;

revoke execute on function public.save_post_tiktok(uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean, text) from public, anon, authenticated;
revoke execute on function public.claim_due_tiktok() from public, anon, authenticated;
grant execute on function public.save_post_tiktok(uuid, uuid, text, text, boolean, boolean, boolean, boolean, boolean, boolean, boolean, text) to service_role;
grant execute on function public.claim_due_tiktok() to service_role;
