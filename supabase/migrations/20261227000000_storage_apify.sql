-- Storage per paket (owner, 2026-12-26): a free user gets trial_storage_mb (50 MB by default, Admin › Paket gratis);
-- a paid plan carries storageMb in billing_catalog's JSON (Admin › Paket & kredit), so it needs no column. Before this,
-- every user had 250 MB. Lowering a quota deletes nothing: a user above it only can't add new files.
alter table public.app_settings
  add column if not exists trial_storage_mb integer not null default 50 check (trial_storage_mb between 1 and 100000);

-- Kunci Apify (owner, 2026-12-26): up to three keys of free Apify accounts, set in Admin › Apify and taken in turn.
-- The token is encrypted with TOKEN_ENCRYPTION_KEY; token_hint is its last 4 characters, all the page shows.
-- usage is the last reading of GET /v2/users/me/limits ({usedUsd, limitUsd, cycleEnd}); skip_until leaves a spent or
-- rejected key out of the turn; notified_status is the status the owner was last told about on Telegram.
create table if not exists public.apify_keys (
  slot smallint primary key check (slot between 1 and 3),
  token_encrypted text not null,
  token_hint text not null,
  active boolean not null default true,
  status text not null default 'belum_dicek'
    check (status in ('belum_dicek', 'sehat', 'hampir_habis', 'habis', 'ditolak', 'limit', 'error')),
  last_error text,
  skip_until timestamptz,
  last_used_at timestamptz,
  usage jsonb,
  checked_at timestamptz,
  notified_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

-- As every table: RLS on with no policies, so only the service role reads it.
alter table public.apify_keys enable row level security;
revoke all on public.apify_keys from anon, authenticated;
