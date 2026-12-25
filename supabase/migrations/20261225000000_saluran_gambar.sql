-- Admin › Saluran gambar: images come from Google Gemini VPS (our Gemini-FastAPI on the worker VPS), 9Router's
-- Antigravity and 9Router's ChatGPT, in the order and mode the admin sets.

-- { mode, order, enabled, models }; empty keeps the funnel Google Gemini VPS -> Antigravity -> ChatGPT.
alter table public.app_settings add column if not exists image_channels jsonb;

-- The Google account's cookie for Google Gemini VPS, AES-GCM encrypted with TOKEN_ENCRYPTION_KEY. The admin saves
-- a new version; the worker writes it on the VPS, restarts Gemini-FastAPI and records the version it applied.
create table if not exists public.gemini_vps_cookie (
  id               boolean primary key default true check (id),
  cookie_encrypted text not null,
  version          integer not null default 1,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references auth.users (id) on delete set null,
  applied_version  integer not null default 0,
  applied_at       timestamptz
);

-- The last thing each channel reported: healthy, or why it couldn't draw and until when it is left out.
create table if not exists public.image_channel_status (
  channel      text primary key check (channel in ('gemini_vps', 'antigravity', 'chatgpt')),
  state        text not null check (state in ('sehat', 'gagal')),
  error_kind   text,
  error_detail text,
  until        timestamptz,
  updated_at   timestamptz not null default now()
);

-- One row per image a channel was asked for, for the usage counts on the page. Older than 30 days is deleted.
create table if not exists public.image_channel_uses (
  id         bigint generated always as identity primary key,
  channel    text not null check (channel in ('gemini_vps', 'antigravity', 'chatgpt')),
  ok         boolean not null,
  error_kind text,
  created_at timestamptz not null default now()
);
create index if not exists image_channel_uses_recent on public.image_channel_uses (channel, created_at desc);

alter table public.gemini_vps_cookie enable row level security;
alter table public.image_channel_status enable row level security;
alter table public.image_channel_uses enable row level security;
revoke all on public.gemini_vps_cookie, public.image_channel_status, public.image_channel_uses from anon, authenticated;
grant all on public.gemini_vps_cookie, public.image_channel_status, public.image_channel_uses to service_role;
