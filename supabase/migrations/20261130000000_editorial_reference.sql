-- The writing reference of a brand: one public Instagram account in the same niche whose carousels the script writer
-- and Cari Ide learn patterns from (how a hook is paid off, the order of the content, how the CTA is written). Only
-- the patterns are kept, never the account's facts, prices, promos or claims, nor its images. Found and read once
-- per brand by the worker, again only when the owner asks (Brand › Akun acuan tulisan).
create table public.editorial_references (
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null,
  -- pending: waiting for the worker; running: being found or read; ready: has examples; none: no account fit well
  -- enough (the owner can name one); failed: Apify or the AI failed twice.
  status text not null default 'pending' check (status in ('pending', 'running', 'ready', 'none', 'failed')),
  -- The account the owner named; '' lets the worker look for one.
  requested_username text not null default '' check (requested_username ~ '^([a-z0-9._]{1,30})?$'),
  username text not null default '' check (username ~ '^([a-z0-9._]{1,30})?$'),
  followers integer,
  -- Why this account was chosen, or why none was.
  reason text not null default '' check (char_length(reason) <= 500),
  -- The accounts considered: username, followers, why it did or did not fit.
  candidates jsonb not null default '[]'::jsonb check (jsonb_typeof(candidates) = 'array'),
  -- The editorial patterns of its best carousels (see editorial-options.ts EditorialExample).
  examples jsonb not null default '[]'::jsonb check (jsonb_typeof(examples) = 'array'),
  error text check (char_length(error) <= 300),
  attempts integer not null default 0,
  claimed_at timestamptz,
  -- When the owner last asked for a new or refreshed account: at most one request a day.
  requested_at timestamptz,
  fetched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, account_id)
);
create index editorial_references_queue on public.editorial_references (updated_at) where status in ('pending', 'running');
alter table public.editorial_references enable row level security;
revoke all on public.editorial_references from anon, authenticated;
grant all on public.editorial_references to service_role;

-- The next brand to find or read: the oldest waiting one, or one whose worker stopped (a run takes a few minutes:
-- Apify, then the AI reading each carousel). A brand already tried twice fails instead of scraping again.
create function public.claim_editorial_reference() returns setof public.editorial_references
language plpgsql set search_path = '' as $$
declare v_user uuid; v_account text;
begin
  update public.editorial_references set status = 'failed', error = 'Gagal dua kali.', updated_at = now()
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 2;
  select r.user_id, r.account_id into v_user, v_account from public.editorial_references r
    where r.status = 'pending' or (r.status = 'running' and r.claimed_at < now() - interval '10 minutes' and r.attempts < 2)
    order by r.updated_at
    for update skip locked limit 1;
  if v_user is null then return; end if;
  return query update public.editorial_references
    set status = 'running', claimed_at = now(), attempts = attempts + 1, updated_at = now()
    where user_id = v_user and account_id = v_account returning *;
end $$;
revoke execute on function public.claim_editorial_reference() from public, anon, authenticated;
grant execute on function public.claim_editorial_reference() to service_role;

-- Finding and reading the account is logged like every AI request (never charged).
alter table public.ai_generations drop constraint ai_generations_task_check;
alter table public.ai_generations add constraint ai_generations_task_check check (task in (
  'captions', 'ideas', 'rewrite', 'hashtags', 'image', 'image_plan',
  'brand_profile', 'brand_visual', 'brand_strategy',
  'content', 'content_slide', 'slide_edit', 'caption_edit', 'content_ideas', 'content_script',
  'website_catalog', 'asset_tags',
  'reply_draft',
  'template_analysis', 'reference_labels',
  'chat', 'deep_search', 'chat_summary',
  'threads_write', 'threads_edit',
  'magic_layers',
  'editorial_reference'
));
