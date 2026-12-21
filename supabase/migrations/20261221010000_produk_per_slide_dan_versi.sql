-- 1. A slide may show several of the owner's real products at once (Grand, Villa and Hiro side by side), so each one is
--    drawn from its own photos instead of being made up. product_group_ids lists them in order (at most 3);
--    product_group_id stays the first of them, for its foreign key and for code from before this file.
-- 2. Urungkan / Ulangi for AI edits of a slide: the slide goes back to the image an edit started from, or forward to
--    the one it made. Old images are kept already (post_slides points at them, so storage cleanup leaves them).
-- Safe to apply before the new code: the old code neither reads the new column nor sends the new keys.

alter table public.post_slides add column product_group_ids uuid[] not null default '{}';

-- The user's non-logo groups among p_ids (a jsonb array of uuid strings), in their order, without repeats, at most 3.
create function public.owned_product_groups(p_user_id uuid, p_ids jsonb)
returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(chosen.id order by chosen.first), '{}')
    from (
      select g.id, min(ids.ordinality) as first
        from jsonb_array_elements_text(case when jsonb_typeof(p_ids) = 'array' then p_ids else '[]'::jsonb end)
               with ordinality as ids (id, ordinality)
        join public.asset_groups g on g.id::text = lower(ids.id) and g.user_id = p_user_id and g.category <> 'logo'
       group by g.id
       order by min(ids.ordinality)
       limit 3
    ) chosen;
$$;

-- As in 20261121010000_aset_semua_kategori.sql, plus each slide's product_group_ids.
create or replace function public.create_content(p_user_id uuid, p_title text, p_caption text, p_slides jsonb,
  p_idea_id uuid, p_pillar_id text default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  v_id uuid;
begin
  if jsonb_typeof(p_slides) is distinct from 'array' or jsonb_array_length(p_slides) not between 1 and 10 then
    raise exception 'invalid_slides';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_slides) as slide
     where nullif(slide ->> 'reference_image_id', '') is not null
       and not exists (
         select 1 from public.brand_reference_images
          where id = (slide ->> 'reference_image_id')::uuid and user_id = p_user_id
       )
  ) then
    raise exception 'invalid_reference';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_slides) as slide
     where nullif(slide ->> 'product_group_id', '') is not null
       and not exists (
         select 1 from public.asset_groups
          where id = (slide ->> 'product_group_id')::uuid and user_id = p_user_id and category <> 'logo'
       )
  ) then
    raise exception 'invalid_product';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_slides) as slide
     where nullif(slide ->> 'attachment_path', '') is not null
       and split_part(slide ->> 'attachment_path', '/', 1) <> p_user_id::text
  ) then
    raise exception 'invalid_attachment';
  end if;

  insert into public.posts (user_id, title, caption, status, pillar_id)
  values (p_user_id, p_title, p_caption, 'draft', nullif(p_pillar_id, ''))
  returning id into v_id;

  insert into public.post_slides
    (user_id, post_id, position, headline, scene, format, role, reference_image_id, reference_id,
     product_group_id, product_group_ids, include_logo, example, attachment_path, attachment_note)
  select p_user_id, v_id, (slides.ordinality - 1)::smallint, coalesce(slides.slide ->> 'headline', ''),
         slides.slide ->> 'scene', slides.slide ->> 'format', nullif(slides.slide ->> 'role', ''), image.id,
         image.reference_id, product.id, public.owned_product_groups(p_user_id, slides.slide -> 'product_group_ids'),
         coalesce((slides.slide ->> 'include_logo')::boolean, false),
         nullif(slides.slide ->> 'example', ''), nullif(slides.slide ->> 'attachment_path', ''),
         coalesce(slides.slide ->> 'attachment_note', '')
    from jsonb_array_elements(p_slides) with ordinality as slides (slide, ordinality)
    left join public.brand_reference_images image
      on image.id = nullif(slides.slide ->> 'reference_image_id', '')::uuid and image.user_id = p_user_id
    left join public.asset_groups product
      on product.id = nullif(slides.slide ->> 'product_group_id', '')::uuid
     and product.user_id = p_user_id and product.category <> 'logo';

  if p_idea_id is not null then
    delete from public.content_ideas where id = p_idea_id and user_id = p_user_id;
  end if;
  return v_id;
end;
$$;

-- As in 20261220010000_revisi_antrean.sql, plus the products the revised slide shows.
create or replace function public.finish_slide_edit(p_user_id uuid, p_id uuid, p_replacement jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_post uuid;
begin
  select post_id into v_post from public.slide_edit_jobs where id = p_id and user_id = p_user_id;
  perform 1 from public.posts where id = v_post for update;
  perform 1 from public.slide_edit_jobs where id = p_id and user_id = p_user_id and status = 'running'
    and (lease is null or lease = (p_replacement->>'lease')::uuid) for update;
  if not found then raise exception 'generation_cancelled'; end if;
  perform public.replace_slide(p_user_id, v_post, (p_replacement->>'oldAssetId')::uuid,
    (p_replacement->>'newAssetId')::uuid, p_replacement->>'headline', p_replacement->>'scene',
    p_replacement->>'format', p_replacement->>'role', (p_replacement->>'referenceImageId')::uuid,
    (p_replacement->>'productGroupId')::uuid, (p_replacement->>'includeLogo')::boolean, p_replacement->>'example');
  update public.post_slides set product_group_ids = public.owned_product_groups(p_user_id, p_replacement->'productGroupIds')
   where user_id = p_user_id and post_id = v_post and asset_id = (p_replacement->>'newAssetId')::uuid;
  update public.slide_edit_jobs set status = 'ready', result_asset_id = (p_replacement->>'newAssetId')::uuid,
    finished_at = now() where id = p_id;
end $$;

-- As in 20261102000000_slide_layers.sql, plus product_group_ids in the copied prompt.
create or replace function public.save_slide_layers(p_user_id uuid, p_post_id uuid, p_old_asset_id uuid, p_new_asset_id uuid, p_doc jsonb)
returns uuid[] language plpgsql set search_path = '' as $$
declare
  v_base     uuid;
  v_original uuid;
  v_old_doc  jsonb;
  v_position smallint;
begin
  perform 1 from public.posts
    where id = p_post_id and user_id = p_user_id
      and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null
    for update;
  if not found then raise exception 'post_locked'; end if;
  if not exists (select 1 from public.assets where id = p_new_asset_id and user_id = p_user_id) then
    raise exception 'invalid_media';
  end if;

  select base_asset_id, original_asset_id, doc into v_base, v_original, v_old_doc
    from public.slide_layers where asset_id = p_old_asset_id and user_id = p_user_id for update;
  if not found then
    -- A flat slide edited for the first time: its image is both the background and the original.
    v_base := p_old_asset_id;
    v_original := p_old_asset_id;
  end if;

  update public.post_media set asset_id = p_new_asset_id
   where post_id = p_post_id and asset_id = p_old_asset_id
  returning position into v_position;
  if not found then raise exception 'slide_not_found'; end if;

  -- The new image keeps the slide's prompt, so an AI edit of it later knows its format and role.
  insert into public.post_slides
    (user_id, post_id, position, headline, scene, format, role, reference_image_id, reference_id,
     product_group_id, product_group_ids, include_logo, example, status, asset_id)
  select p_user_id, p_post_id, v_position, s.headline, s.scene, s.format, s.role, s.reference_image_id, s.reference_id,
         s.product_group_id, s.product_group_ids, s.include_logo, s.example, 'ready', p_new_asset_id
    from public.post_slides s
   where s.asset_id = p_old_asset_id and s.user_id = p_user_id
   order by s.created_at desc
   limit 1;

  delete from public.slide_layers where asset_id = p_old_asset_id and user_id = p_user_id;
  insert into public.slide_layers (asset_id, user_id, base_asset_id, original_asset_id, doc)
    values (p_new_asset_id, p_user_id, v_base, v_original, p_doc)
    on conflict (asset_id) do update
      set base_asset_id = excluded.base_asset_id, original_asset_id = excluded.original_asset_id,
          doc = excluded.doc, updated_at = now();
  update public.posts set updated_at = now() where id = p_post_id;

  return public.unused_layer_assets(p_user_id, v_old_doc, array[p_old_asset_id]);
end $$;

-- Urungkan / Ulangi: the slide showing p_asset_id shows p_target_asset_id again, when one AI edit of this post led from
-- one of them to the other. Its prompt row is still there (post_slides keeps one per image), so the next edit starts
-- from that version's scene and products.
create function public.restore_slide_version(p_user_id uuid, p_post_id uuid, p_asset_id uuid, p_target_asset_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.posts
    where id = p_post_id and user_id = p_user_id
      and status in ('draft', 'scheduled', 'failed', 'cancelled') and ig_container_id is null
    for update;
  if not found then raise exception 'post_locked'; end if;
  if not exists (
    select 1 from public.slide_edit_jobs
     where post_id = p_post_id and user_id = p_user_id and status = 'ready'
       and ((asset_id = p_asset_id and result_asset_id = p_target_asset_id)
         or (asset_id = p_target_asset_id and result_asset_id = p_asset_id))
  ) then
    raise exception 'version_not_found';
  end if;
  if exists (
    select 1 from public.slide_edit_jobs
     where post_id = p_post_id and asset_id = p_asset_id and status in ('pending', 'running')
  ) then
    raise exception 'edit_in_progress';
  end if;
  if not exists (select 1 from public.assets where id = p_target_asset_id and user_id = p_user_id) then
    raise exception 'invalid_media';
  end if;
  if exists (select 1 from public.post_media where post_id = p_post_id and asset_id = p_target_asset_id) then
    raise exception 'slide_not_found';
  end if;

  update public.post_media set asset_id = p_target_asset_id where post_id = p_post_id and asset_id = p_asset_id;
  if not found then raise exception 'slide_not_found'; end if;
  update public.posts set updated_at = now() where id = p_post_id;
end $$;

revoke execute on function public.owned_product_groups(uuid, jsonb),
  public.restore_slide_version(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.owned_product_groups(uuid, jsonb),
  public.restore_slide_version(uuid, uuid, uuid, uuid) to service_role;
