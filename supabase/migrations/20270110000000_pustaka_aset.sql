-- The owner's pack of sound effects and moving backgrounds in the video editor: the files lie once under library/ in the
-- video bucket, and an account that uses one gets a row of this origin.
alter table public.video_assets drop constraint if exists video_assets_origin_check;
alter table public.video_assets add constraint video_assets_origin_check
  check (origin in ('upload', 'record', 'voice', 'boost', 'commons', 'pexels', 'pixabay', 'link', 'ai', 'music', 'stock'));

-- Who may take from it, changed in Admin › Pengaturan without a deploy: off = nobody, test = admins and VIDEO_TEST_EMAILS,
-- all = everyone who may use the video editor.
alter table public.app_settings add column if not exists stock_access text not null default 'test'
  check (stock_access in ('off', 'test', 'all'));
