-- Who may use the video editor, changed in Admin › Pengaturan without a deploy:
-- off = nobody and the worker starts nothing, test = admins and VIDEO_TEST_EMAILS, all = everyone.
alter table public.app_settings add column if not exists video_access text not null default 'test'
  check (video_access in ('off', 'test', 'all'));
