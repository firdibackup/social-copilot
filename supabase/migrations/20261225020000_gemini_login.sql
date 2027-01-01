-- Google Gemini VPS signs its Google account in by itself (scripts/gemini-vps/login.py on the worker VPS), so a cookie
-- that Google signed out is replaced without the admin. One row: the account's sign-in, encrypted with
-- TOKEN_ENCRYPTION_KEY like the cookie, and the state of the last sign-in for Admin › Saluran gambar.
create table if not exists public.gemini_vps_login (
  id                        boolean primary key default true check (id),
  email                     text,
  password_encrypted        text,
  totp_encrypted            text,
  -- diam: nothing to do; berjalan: the worker is signing in; berhasil: a fresh cookie was saved;
  -- perlu_bantuan: Google asked for something only a person can give; gagal: the sign-in didn't finish.
  status                    text not null default 'diam' check (status in ('diam', 'berjalan', 'berhasil', 'perlu_bantuan', 'gagal')),
  message                   text,
  mode                      text check (mode in ('otomatis', 'bantuan')),
  -- What the admin asked for and the worker hasn't started yet.
  requested                 text check (requested in ('otomatis', 'bantuan')),
  requested_at              timestamptz,
  failures                  integer not null default 0,
  started_at                timestamptz,
  finished_at               timestamptz,
  succeeded_at              timestamptz,
  -- The screen of the VPS browser through noVNC while a person helps (mode bantuan).
  remote_url                text,
  remote_password_encrypted text,
  remote_until              timestamptz,
  updated_at                timestamptz not null default now(),
  updated_by                uuid references auth.users (id) on delete set null
);

alter table public.gemini_vps_login enable row level security;
revoke all on public.gemini_vps_login from anon, authenticated;
grant all on public.gemini_vps_login to service_role;

notify pgrst, 'reload schema';
