-- Viral di TikTok: what is liked fast on TikTok's public topic pages, collected by the video worker for the Reels of
-- admins and test accounts. A table of its own beside trend_ideas, so nothing here can ever show up among the news a
-- customer sees, whatever version of the site is running. The films themselves are never stored here.

create table public.tiktok_trends (
  id         uuid primary key default gen_random_uuid(),
  video_id   text not null unique check (video_id ~ '^[0-9]{15,20}$'),
  maker      text not null check (maker ~ '^[A-Za-z0-9_.-]{1,40}$'),
  -- The maker's own words, kept as the facts to work from; the title, summary and angle are the AI's.
  caption    text not null default '' check (char_length(caption) <= 300),
  title      text not null default '' check (char_length(title) <= 120),
  summary    text not null default '' check (char_length(summary) <= 400),
  angle      text not null default '' check (char_length(angle) <= 200),
  category   text not null default 'umum' check (category in (
    'umkm', 'kuliner', 'fashion', 'teknologi', 'gaya_hidup', 'viral', 'olahraga', 'dunia', 'umum'
  )),
  score      smallint not null default 0 check (score between 0 and 100),
  likes      bigint not null check (likes >= 0),
  comments   bigint check (comments >= 0),
  -- A signed address on TikTok's image servers: it ends by itself, and a later look at the page renews it.
  thumb_url  text check (thumb_url ~ '^https://[a-z0-9-]+\.tiktokcdn(-us|-eu)?\.com/' and char_length(thumb_url) <= 2100),
  posted_at  timestamptz not null,
  -- When these numbers were read.
  seen_at    timestamptz not null default now(),
  -- False: judged and turned down, kept so that it is never judged (and paid for) again.
  kept       boolean not null,
  constraint tiktok_trends_kept_filled check (not kept or (title <> '' and angle <> ''))
);
create index tiktok_trends_posted_at_idx on public.tiktok_trends (posted_at desc);

-- One row per collection: when the list was last refreshed and what went wrong.
create table public.tiktok_trend_runs (
  id          uuid primary key default gen_random_uuid(),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  added       integer not null default 0,
  error       text
);
create index tiktok_trend_runs_started_at_idx on public.tiktok_trend_runs (started_at desc);

-- What one account has with a trend: the content pillar it fits with the brand's own angle, hidden, or already made.
create table public.tiktok_trend_fits (
  user_id    uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  trend_id   uuid not null references public.tiktok_trends (id) on delete cascade,
  -- Which pillars the match was made for; another strategy asks for a new match. Null: not matched yet.
  pillars    text,
  pillar_id  text,
  angle      text check (char_length(angle) <= 200),
  hidden     boolean not null default false,
  made       boolean not null default false,
  primary key (user_id, account_id, trend_id)
);

alter table public.tiktok_trends enable row level security;
alter table public.tiktok_trend_runs enable row level security;
alter table public.tiktok_trend_fits enable row level security;
revoke all on public.tiktok_trends, public.tiktok_trend_runs, public.tiktok_trend_fits from anon, authenticated;
grant all on public.tiktok_trends, public.tiktok_trend_runs, public.tiktok_trend_fits to service_role;
