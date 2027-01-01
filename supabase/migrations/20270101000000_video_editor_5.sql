-- Who may put a Reels from the video editor on the Instagram schedule, changed in Admin › Pengaturan without a deploy:
-- off = nobody, test = admins and VIDEO_TEST_EMAILS, all = everyone. Making and downloading a Reels does not ask this.
alter table public.app_settings add column if not exists reel_publish text not null default 'test'
  check (reel_publish in ('off', 'test', 'all'));
