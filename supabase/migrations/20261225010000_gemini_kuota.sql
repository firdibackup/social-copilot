-- Google Gemini VPS's remaining usage credits (5-hour and weekly windows) and the learned credits per image, written by
-- the worker every few minutes for Admin > Saluran gambar (src/lib/gemini-usage-options.ts). Cleared with a new cookie.
alter table public.gemini_vps_cookie add column if not exists usage jsonb;
