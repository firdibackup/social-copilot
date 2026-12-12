begin;
select plan(5);

-- Claims slides until none is left and lists the positions it took from the given posts, labelled A, B, ...
create function pg_temp.claim_all(posts uuid[]) returns text language plpgsql as $$
declare c record; taken text := ''; i int;
begin
  for i in 1..50 loop
    select * into c from public.claim_next_slide();
    exit when c.id is null;
    if c.post_id = any(posts) then
      taken := taken || chr(64 + array_position(posts, c.post_id)) || c.position || ' ';
    end if;
  end loop;
  return trim(taken);
end $$;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'parallel-slides@example.com', 'authenticated', 'authenticated');
insert into public.posts (id, user_id) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-0000000000a1');

-- Cover, three inner slides and a CTA.
insert into public.post_slides (user_id, post_id, position, scene, format, role) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 0, 'x', '4:5', 'cover'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 1, 'x', '4:5', 'isi'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 2, 'x', '4:5', 'isi'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 3, 'x', '4:5', 'isi'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', 4, 'x', '4:5', 'cta');

select is(pg_temp.claim_all(array['00000000-0000-4000-8000-0000000000b1'::uuid]), 'A0 A1 A4',
  'cover, first inner slide and CTA start together');

update public.post_slides set status = 'ready' where post_id = '00000000-0000-4000-8000-0000000000b1' and position = 1;
select is(pg_temp.claim_all(array['00000000-0000-4000-8000-0000000000b1'::uuid]), 'A2 A3',
  'the other inner slides start together once one inner slide is ready');

-- The first inner slide failed: the next one takes its place.
insert into public.post_slides (user_id, post_id, position, scene, format, role, status) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2', 0, 'x', '4:5', 'cover', 'ready'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2', 1, 'x', '4:5', 'isi', 'failed'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2', 2, 'x', '4:5', 'isi', 'pending'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2', 3, 'x', '4:5', 'isi', 'pending');

select is(pg_temp.claim_all(array['00000000-0000-4000-8000-0000000000b2'::uuid]), 'A2',
  'after a failed first inner slide only the next inner slide starts');

update public.post_slides set status = 'ready' where post_id = '00000000-0000-4000-8000-0000000000b2' and position = 2;
select is(pg_temp.claim_all(array['00000000-0000-4000-8000-0000000000b2'::uuid]), 'A3',
  'the rest follow the inner slide that replaced it');

-- Two posts waiting: they take turns instead of the older one taking every slot.
insert into public.post_slides (user_id, post_id, position, scene, format, role, created_at) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b3', 0, 'x', '4:5', 'cover', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b3', 1, 'x', '4:5', 'isi', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b3', 2, 'x', '4:5', 'cta', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b4', 0, 'x', '4:5', 'cover', now() - interval '1 minute'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b4', 1, 'x', '4:5', 'isi', now() - interval '1 minute'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b4', 2, 'x', '4:5', 'cta', now() - interval '1 minute');

select is(pg_temp.claim_all(array['00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-0000000000b4']::uuid[]),
  'A0 B0 A1 B1 A2 B2', 'two posts take turns');

select * from finish();
rollback;
