-- The template pack the owner picked from the design showcase (onboarding, Brand): the id of the source template
-- its cover, inner and CTA templates were cut from (see packIdOf). Buat starts a new post from it when the owner
-- has no Instagram carousel of their own. '' for none.
alter table public.brand_kit
  add column template_pack text not null default '' check (template_pack ~ '^([A-Za-z0-9_-]{6,24})?$');
alter table public.onboarding
  add column template_pack text not null default '' check (template_pack ~ '^([A-Za-z0-9_-]{6,24})?$');
