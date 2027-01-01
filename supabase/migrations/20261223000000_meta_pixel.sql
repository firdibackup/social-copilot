-- Meta Pixel + Conversions API (23 Des 2026).
-- 1. The campaign's UTM tags, saved with each new account next to the ref, landing page and referrer.
-- 2. The visitor a checkout was made by, when they allowed tracking: Mayar's webhook carries no cookies, so the
--    Purchase sent to Meta after payment reads this. Null = no consent, nothing is sent. Holds the SHA-256 of the
--    email (never the address), Meta's _fbp/_fbc cookies, IP, user agent and page URL.
-- Run this before deploying the code that writes these columns.

alter table public.signup_sources
  add column if not exists utm_source text not null default '' check (char_length(utm_source) <= 100),
  add column if not exists utm_medium text not null default '' check (char_length(utm_medium) <= 100),
  add column if not exists utm_campaign text not null default '' check (char_length(utm_campaign) <= 100),
  add column if not exists utm_content text not null default '' check (char_length(utm_content) <= 100);

alter table public.payments
  add column if not exists meta_tracking jsonb;
