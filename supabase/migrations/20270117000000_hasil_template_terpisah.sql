-- Slides made from a template (Template Carousely, Boost FYP) were stored as uploads, so Aset showed them among the
-- owner's own photos. New ones are stored as AI results; this moves the earlier ones. Run after deploying the site and
-- the worker; running it again changes nothing.

-- A template slide is the original of a layered slide whose background was stored with it as an uploaded layer image.
-- A photo of the owner is its own background, and Magic Layers stores its background as an AI result.
update public.assets a set origin = 'ai'
 where a.origin = 'upload' and a.group_id is null and a.source_url is null
   and a.storage_path not like a.user_id::text || '/layers/%'
   and exists (
     select 1 from public.slide_layers l join public.assets b on b.id = l.base_asset_id
      where l.original_asset_id = a.id and b.origin = 'upload' and b.storage_path like a.user_id::text || '/layers/%'
   );
