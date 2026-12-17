-- User-specific evidence must not block account deletion; shared evidence has no user_id.
alter table public.study_cases
  drop constraint study_cases_user_id_fkey,
  add constraint study_cases_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade;
