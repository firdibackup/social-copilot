-- What the image prompt and the slide stamp need to know about a template besides its style and label: whether
-- its design uses a photo (a typographic template must not get one), and its small details (handle, slide number,
-- swipe arrow, progress bar) with where they sit. Read by AI once per template; null/empty until then.
alter table public.design_templates
  add column photo boolean,
  add column marks jsonb not null default '[]'::jsonb check (jsonb_typeof(marks) = 'array'),
  add column details_at timestamptz;

comment on column public.design_templates.photo is 'Whether the design uses a photograph; null until read';
comment on column public.design_templates.marks is 'Small details stamped in code: [{"kind":"handle|number|arrow|progress","at":"top-left|…","format":"padded|fraction|plain"}]';
