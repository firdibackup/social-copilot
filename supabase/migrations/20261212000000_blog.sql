-- Blog: articles, their categories, old slugs and saved versions, written by admins in /admin/blog and read by the
-- public /blog pages through the server. Same rules as the other tables: RLS on with no policies, so only the
-- server's service-role key can read or write; the admin check is requireAdmin() in every action and route.
-- Rules: Shared/carousely/blog/SPEC.md (SEO Specialist).

create table public.blog_categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  name        text not null check (length(name) between 1 and 80),
  -- Shown above the category's list; the page is only public with at least one live article.
  description text not null default '' check (length(description) <= 2000),
  created_at  timestamptz not null default now()
);

-- `content` is the editor's document (Tiptap JSON); src/lib/blog-render.ts turns it into HTML through an allowlist,
-- so nothing stored here is ever sent to a browser as raw HTML.
-- Status: a draft is never public; a published post whose published_at is still ahead is scheduled and shows from
-- that moment; an archived one answers 301 to archive_redirect, or 410 when that is null.
create table public.blog_posts (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  title              text not null default '' check (length(title) <= 200),
  seo_title          text not null default '' check (length(seo_title) <= 120),
  meta_description   text not null default '' check (length(meta_description) <= 320),
  excerpt            text not null default '' check (length(excerpt) <= 200),
  focus_keyword      text not null default '' check (length(focus_keyword) <= 100),
  keywords           text[] not null default '{}' check (cardinality(keywords) <= 5),
  content            jsonb not null default '{"type":"doc","content":[]}',
  -- { src, widths, alt, width, height, kind, credit…, crops: { og, wide, standard, square } }
  cover              jsonb,
  category_id        uuid references public.blog_categories (id) on delete set null,
  tags               text[] not null default '{}' check (cardinality(tags) <= 8),
  status             text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at       timestamptz,
  -- dateModified: moved only when an admin marks a save as a real content update, never for a typo fix.
  content_updated_at timestamptz,
  noindex            boolean not null default false,
  canonical_url      text check (canonical_url is null or canonical_url ~ '^https://carousely\.ai\.id/'),
  archive_redirect   text check (archive_redirect is null or archive_redirect ~ '^/'),
  author_id          uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (status = 'draft' or published_at is not null)
);

create index blog_posts_live_idx on public.blog_posts (status, published_at desc);
create index blog_posts_category_idx on public.blog_posts (category_id);

-- A published post's earlier slugs. Each points at the post, not at a slug, so an old URL always 301s straight to
-- the current one with no chain.
create table public.blog_slug_history (
  slug       text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  post_id    uuid not null references public.blog_posts (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index blog_slug_history_post_idx on public.blog_slug_history (post_id);

-- The editor's saved versions, newest kept (src/lib/blog.ts trims to the last 20).
create table public.blog_post_versions (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.blog_posts (id) on delete cascade,
  snapshot   jsonb not null,
  saved_by   uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index blog_post_versions_post_idx on public.blog_post_versions (post_id, created_at desc);

alter table public.blog_categories enable row level security;
alter table public.blog_posts enable row level security;
alter table public.blog_slug_history enable row level security;
alter table public.blog_post_versions enable row level security;

-- Blog images (uploads, AI images, downloaded stock photos) as WebP, plus each cover's link picture as JPEG, which
-- every link preview reads. Public to read so the pages link them directly; only the service role writes (no
-- storage policies, so anon and signed-in users are refused).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blog', 'blog', true, 5242880, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;
