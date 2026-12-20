-- A message Mimo could not answer gives its use back, and a conversation has one answer in the making at a time.

-- The day the message was counted on (reserve_billing_daily_usage, reserve_trial_chat); null on jobs from before.
alter table public.chat_jobs add column usage_day date;

-- On the status change itself, so it happens once, whether the worker gave up or claim_chat_job did after a crash.
create function public.refund_failed_chat() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform public.release_sigap_daily_usage(new.user_id, 'chat', new.usage_day);
  return null;
end $$;
revoke execute on function public.refund_failed_chat() from public, anon, authenticated;
create trigger chat_jobs_refund after update of status on public.chat_jobs
  for each row when (new.status = 'failed' and old.status in ('pending', 'running') and new.usage_day is not null)
  execute function public.refund_failed_chat();

-- The route looks first; two tabs sending at the same moment both saw no job.
create unique index chat_jobs_one_active on public.chat_jobs (session_id) where status in ('pending', 'running');

notify pgrst, 'reload schema';
