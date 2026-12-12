-- Blog measurement (blog SPEC §11): where each sign-up came from, and clicks on a blog post's sign-up button.
-- Server-only (service role), like funnel_events; no personal data beyond the account id.

create table public.signup_sources (
  user_id uuid primary key references auth.users (id) on delete cascade,
  source text not null default '' check (char_length(source) <= 80),
  landing_path text not null default '' check (char_length(landing_path) <= 200),
  referrer_host text not null default '' check (char_length(referrer_host) <= 120),
  created_at timestamptz not null default now()
);
create index signup_sources_source on public.signup_sources (source, created_at);
alter table public.signup_sources enable row level security;
revoke all on public.signup_sources from anon, authenticated;
grant all on public.signup_sources to service_role;

create table public.blog_cta_clicks (
  id bigint generated always as identity primary key,
  slug text not null check (char_length(slug) between 1 and 60),
  created_at timestamptz not null default now()
);
create index blog_cta_clicks_slug on public.blog_cta_clicks (slug, created_at);
alter table public.blog_cta_clicks enable row level security;
revoke all on public.blog_cta_clicks from anon, authenticated;
grant all on public.blog_cta_clicks to service_role;
