-- The floating WhatsApp button (home page and dashboard). Null uses the number in the code (src/lib/app-settings.ts);
-- an empty string hides the button. Digits only, international form without "+", e.g. 6287731803158.
alter table public.app_settings
  add column if not exists whatsapp_number text check (whatsapp_number ~ '^([1-9][0-9]{9,14})?$');
