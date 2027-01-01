-- Who may have a Reels made from a story (Boost FYP's Jadikan Reels), changed in Admin › Pengaturan without a deploy:
-- off = nobody, test = admins and VIDEO_TEST_EMAILS, all = everyone who may use the video editor. The editor itself does not ask this.
alter table public.app_settings add column if not exists reel_access text not null default 'test'
  check (reel_access in ('off', 'test', 'all'));
