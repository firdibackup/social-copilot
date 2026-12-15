-- Boost FYP (formerly Ide Konten, CEO 15 Dec 2026): an idea made from a trend remembers it, so Buat opens it in Boost
-- mode and the worker can read the story's article and photo. The trend may be deleted later; the idea stays.
alter table public.content_ideas
  add column if not exists trend_id uuid references public.trend_ideas (id) on delete set null;

-- Where each Buat draft came from (SEO Specialist's SPEC-ANALITIK-BUAT.md): written by the server after the draft is
-- saved, read only with the service role. A failed insert is logged and never fails the draft.
create table if not exists public.post_origins (
  id               uuid primary key default gen_random_uuid(),
  post_id          uuid unique references public.posts (id) on delete set null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  mode             text not null check (mode in ('template', 'ai')),
  template_slug    text,
  picked_by        text check (picked_by in ('ai', 'user')),
  brand_colors     boolean not null default true,
  source           text not null default 'manual' check (source in ('manual', 'boost', 'momen')),
  trend_idea_id    uuid,
  cover_from       text check (cover_from in ('artikel', 'aset', 'ai', 'teks')),
  photo_ai_illustration smallint not null default 0,
  slide_count      smallint not null check (slide_count between 1 and 10),
  photo_aset       smallint not null default 0,
  photo_ai         smallint not null default 0,
  photo_empty      smallint not null default 0,
  template_swaps   smallint not null default 0,
  credits_shown    integer,
  credits_charged  integer,
  created_at       timestamptz not null default now()
);
create index if not exists post_origins_created_idx on public.post_origins (created_at);
alter table public.post_origins enable row level security;
revoke all on public.post_origins from anon, authenticated;

-- Admin switch "Matikan foto berita": off, every Boost cover is the big-text one.
alter table public.app_settings add column if not exists boost_news_photos boolean not null default true;
