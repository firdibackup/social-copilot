-- Ide Konten: news and trends picked by the AI every hour from Indonesian news feeds, each with a carousel angle for
-- small businesses, shown to every owner on /ide. The rows are shared (not per user); only the worker writes them.

create table public.trend_ideas (
  id           uuid primary key default gen_random_uuid(),
  url          text not null unique check (url ~ '^https?://' and char_length(url) <= 1000),
  -- The outlet's headline, kept as published and shown with its source.
  title        text not null check (char_length(title) between 1 and 300),
  -- One sentence in the AI's own words, from the feed's description only.
  summary      text not null default '' check (char_length(summary) <= 400),
  -- The carousel idea the owner turns into a post.
  angle        text not null check (char_length(angle) between 1 and 200),
  category     text not null check (category in (
    'umkm', 'kuliner', 'fashion', 'teknologi', 'gaya_hidup', 'viral', 'olahraga', 'dunia', 'umum'
  )),
  -- How useful the story is as a carousel topic for an Indonesian small business, 0–100.
  score        smallint not null check (score between 0 and 100),
  source       text not null check (char_length(source) between 1 and 80),
  published_at timestamptz not null,
  created_at   timestamptz not null default now()
);
create index trend_ideas_published_at_idx on public.trend_ideas (published_at desc);

-- Every feed item the AI already judged, kept or not, so an hourly run never pays to judge it again.
create table public.trend_seen (
  url     text primary key check (char_length(url) <= 1000),
  seen_at timestamptz not null default now()
);
create index trend_seen_seen_at_idx on public.trend_seen (seen_at);

-- One row per hourly run: when the list was last refreshed ("Diperbarui 5 mnt lalu") and what went wrong.
create table public.trend_runs (
  id          uuid primary key default gen_random_uuid(),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  added       integer not null default 0,
  error       text
);
create index trend_runs_started_at_idx on public.trend_runs (started_at desc);

-- Which trend ideas an owner already turned into a carousel ("Sudah dibuat"), per Instagram account.
create table public.trend_idea_uses (
  user_id    uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  trend_id   uuid not null references public.trend_ideas (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, account_id, trend_id)
);

-- The facts an idea was written from (a news story, a sales moment), read by the script writer with the idea.
alter table public.content_ideas
  add column brief text check (brief is null or char_length(brief) <= 2000);

alter table public.trend_ideas enable row level security;
alter table public.trend_seen enable row level security;
alter table public.trend_runs enable row level security;
alter table public.trend_idea_uses enable row level security;
revoke all on public.trend_ideas, public.trend_seen, public.trend_runs, public.trend_idea_uses from anon, authenticated;
grant all on public.trend_ideas, public.trend_seen, public.trend_runs, public.trend_idea_uses to service_role;
