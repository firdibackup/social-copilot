begin;
select plan(7);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000c1', 'idea-jobs@example.com', 'authenticated', 'authenticated');

insert into public.idea_jobs (user_id, account_id, language, created_at) values
  ('00000000-0000-4000-8000-0000000000c1', 'ig-a', 'id', now() - interval '2 minutes');

select throws_ok(
  $$insert into public.idea_jobs (user_id, account_id, language) values ('00000000-0000-4000-8000-0000000000c1', 'ig-a', 'id')$$,
  '23505', null, 'an account has one search going at a time');

insert into public.idea_jobs (user_id, account_id, language, created_at) values
  ('00000000-0000-4000-8000-0000000000c1', 'ig-b', 'en', now() - interval '1 minute');

select is((select account_id from public.claim_idea_job()), 'ig-a', 'the oldest waiting search goes first');
select is((select account_id from public.claim_idea_job()), 'ig-b', 'the next claim takes the next search');
select is((select count(*)::int from public.claim_idea_job()), 0, 'a search being worked on is not taken twice');

-- The worker on ig-a went silent: it is taken again, once.
update public.idea_jobs set claimed_at = now() - interval '2 minutes' where account_id = 'ig-a';
select is((select attempts from public.claim_idea_job()), 2, 'a silent search is taken again');

update public.idea_jobs set claimed_at = now() - interval '2 minutes' where account_id = 'ig-a';
select is((select count(*)::int from public.claim_idea_job()), 0, 'a search tried twice is not taken a third time');
select is((select status from public.idea_jobs where account_id = 'ig-a'), 'failed', 'a search tried twice fails instead of looping');

select * from finish();
rollback;
