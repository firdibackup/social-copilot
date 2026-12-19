-- Auto DM never stays silent: the "belum follow" text the owner can edit, and one answer at a time per person.
-- Safe before the new code is live: only new columns with defaults, new functions, and claim_auto_dm_run() with the
-- same arguments and result.

-- Empty: the app's own text (DEFAULT_NOT_FOLLOW_TEXT), so rules from before this column send it too.
alter table public.auto_dm_rules add column not_follow_text text not null default '';

alter table public.auto_dm_runs
  -- Someone (webhook or worker) is answering this person until then; a crashed one frees itself.
  add column answering_until  timestamptz,
  -- Messages sent up to here already got their answer: the rest of a burst of taps.
  add column answered_through timestamptz,
  -- The newest tap that came in while an answer was on its way.
  add column pending_at       timestamptz,
  -- The button titles this run sent: the worker sees a tap only as a message with the title, also after a rename.
  add column buttons          text[] not null default '{}',
  -- The DMs this run sent, to tell them from the owner's own replies.
  add column sent_mids        text[] not null default '{}';

-- As in 20261019130000_auto_dm.sql, except that a first DM that failed, or got stuck on its way, no longer keeps the
-- person's next comment from its answer for p_person_hours. The comment it belongs to is never tried again (the
-- unique trigger_id): after a timeout its DM may have gone out.
create or replace function public.claim_auto_dm_run(
  p_user_id      uuid,
  p_rule_id      uuid,
  p_source       text,
  p_trigger_id   text,
  p_person_id    text,
  p_username     text,
  p_text         text,
  p_person_hours integer
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_account_id text;
  v_id uuid;
begin
  select account_id into v_account_id from public.auto_dm_rules where id = p_rule_id and user_id = p_user_id;
  if v_account_id is null then
    return null;
  end if;

  if p_person_id is not null then
    perform pg_advisory_xact_lock(hashtext(p_rule_id::text || ':' || p_person_id));
    if exists (
      select 1 from public.auto_dm_runs
       where rule_id = p_rule_id
         and person_id = p_person_id
         and created_at > now() - make_interval(hours => p_person_hours)
         and step <> 'failed'
         and (step <> 'started' or created_at > now() - interval '5 minutes')
    ) then
      return null;
    end if;
  end if;

  insert into public.auto_dm_runs (user_id, account_id, rule_id, source, trigger_id, person_id, username, text)
  values (p_user_id, v_account_id, p_rule_id, p_source, p_trigger_id, p_person_id, p_username, coalesce(p_text, ''))
  on conflict (user_id, source, trigger_id) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- Takes the next answer of a rule to one person. A tap goes on with the newest run; a keyword too, unless that run
-- is older than p_person_hours, and then starts a new one. Returns no row when the message already has its answer
-- or another one is on its way: a tap is then left for that one to pick up (finish_auto_dm_answer).
create function public.claim_auto_dm_answer(
  p_user_id       uuid,
  p_rule_id       uuid,
  p_tap           boolean,
  p_mid           text,
  p_igsid         text,
  p_username      text,
  p_text          text,
  p_sent_at       timestamptz,
  p_person_hours  integer,
  p_lease_seconds integer
)
returns table (run_id uuid, run_step text)
language plpgsql
set search_path = ''
as $$
declare
  v_account_id text;
  v_run public.auto_dm_runs;
begin
  select account_id into v_account_id from public.auto_dm_rules where id = p_rule_id and user_id = p_user_id;
  if v_account_id is null then
    return;
  end if;

  -- The same lock as claim_auto_dm_run().
  perform pg_advisory_xact_lock(hashtext(p_rule_id::text || ':' || p_igsid));
  select * into v_run from public.auto_dm_runs
   where rule_id = p_rule_id
     and (igsid = p_igsid or person_id = p_igsid)
     and (p_tap or created_at > now() - make_interval(hours => p_person_hours))
   order by created_at desc
   limit 1
     for update;

  if not found then
    return query
      insert into public.auto_dm_runs
        (user_id, account_id, rule_id, source, trigger_id, person_id, igsid, username, text, answering_until, answered_through)
      values
        (p_user_id, v_account_id, p_rule_id, 'dm', p_mid, p_igsid, p_igsid, p_username, coalesce(p_text, ''),
         now() + make_interval(secs => p_lease_seconds), p_sent_at)
      on conflict (user_id, source, trigger_id) do nothing
      returning id, step;
    return;
  end if;

  if p_sent_at <= v_run.answered_through then
    return;
  end if;
  if v_run.answering_until > now() then
    if p_tap then
      update public.auto_dm_runs set pending_at = greatest(pending_at, p_sent_at) where id = v_run.id;
    end if;
    return;
  end if;

  update public.auto_dm_runs
     set answering_until = now() + make_interval(secs => p_lease_seconds), pending_at = null, igsid = p_igsid,
         answered_through = greatest(answered_through, p_sent_at)
   where id = v_run.id;
  return query select v_run.id, v_run.step;
end;
$$;

-- Stores how an answer ended. True: a tap came in after p_through meanwhile, and the caller answers that one too.
create function public.finish_auto_dm_answer(
  p_user_id       uuid,
  p_run_id        uuid,
  p_step          text,
  p_error         text,
  p_igsid         text,
  p_through       timestamptz,
  p_mid           text,
  p_buttons       text[],
  p_lease_seconds integer
)
returns boolean
language sql
set search_path = ''
as $$
  update public.auto_dm_runs
     set step = p_step,
         error = p_error,
         igsid = coalesce(p_igsid, igsid),
         -- pending_at too: either this answer covers it or the caller's next one does.
         answered_through = greatest(answered_through, p_through, pending_at),
         answering_until = case when pending_at > p_through then now() + make_interval(secs => p_lease_seconds) end,
         pending_at = null,
         sent_mids = case when p_mid is null then sent_mids else sent_mids || p_mid end,
         buttons = buttons || array(select title from unnest(p_buttons) as title where title <> all (buttons)),
         updated_at = now()
   where id = p_run_id and user_id = p_user_id
  returning answering_until is not null;
$$;

revoke execute on function public.claim_auto_dm_answer(uuid, uuid, boolean, text, text, text, text, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_auto_dm_answer(uuid, uuid, boolean, text, text, text, text, timestamptz, integer, integer)
  to service_role;
revoke execute on function public.finish_auto_dm_answer(uuid, uuid, text, text, text, timestamptz, text, text[], integer)
  from public, anon, authenticated;
grant execute on function public.finish_auto_dm_answer(uuid, uuid, text, text, text, timestamptz, text, text[], integer)
  to service_role;
