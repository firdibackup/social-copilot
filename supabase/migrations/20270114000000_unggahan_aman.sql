-- Uploads from the browser land here first. Storage itself refuses what is larger than 20 MB or of another type, so an
-- upload link can't be used to fill the storage; the site checks the file and moves it to the `video` bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('unggah', 'unggah', false, 20971520, array['video/*', 'audio/*', 'image/*', 'application/octet-stream'])
on conflict (id) do nothing;

-- What was sent and never finished. An upload link works for two hours.
create or replace function public.stale_uploads(p_limit integer)
returns setof text language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
    where o.bucket_id = 'unggah' and o.created_at < now() - interval '3 hours'
    order by o.created_at limit least(greatest(p_limit, 0), 1000);
$$;
revoke execute on function public.stale_uploads(integer) from public, anon, authenticated;
grant execute on function public.stale_uploads(integer) to service_role;

-- The app only ever talks to the database as service_role. Row level security already hides everything from the public
-- roles; now they hold no rights either, on these and on whatever is added later.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
