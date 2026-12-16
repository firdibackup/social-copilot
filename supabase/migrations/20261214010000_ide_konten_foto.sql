-- Ide Konten cards show the thumbnail the outlet put in its RSS item, loaded from the outlet's own server (never
-- downloaded or used in a carousel). Null when the feed had none; the card then shows an icon.
alter table public.trend_ideas
  add column if not exists image_url text check (image_url ~ '^https://' and char_length(image_url) <= 1000);
