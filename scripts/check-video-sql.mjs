// The video editor's projects, files, queue and Reels posts, run against isolated PostgreSQL (PGlite), never a customer's database.
// node scripts/check-video-sql.mjs <pglite-module>/dist/index.js
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const sql = (name) => readFile(`supabase/migrations/${name}`, 'utf8')
/** One function of an applied migration, up to the line that closes it. */
const part = (text, start, end = 'end $$;') => {
  const from = text.indexOf(start)
  return text.slice(from, text.indexOf(end, from) + end.length)
}
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage;
  create table auth.users(id uuid primary key);
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, metadata jsonb, created_at timestamptz default now());
  create table public.instagram_connections(user_id uuid primary key, instagram_user_id text);
  create table public.posts(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete cascade, account_id text,
    caption text default '', status text default 'draft', ig_container_id text, scheduled_at timestamptz, next_attempt_at timestamptz,
    attempt_count integer default 0, last_error text, locked_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(),
    instagram_enabled boolean default true);
  create table public.assets(id uuid primary key, user_id uuid references auth.users on delete cascade, account_id text, origin text default 'ai',
    storage_path text default '', size_bytes integer default 1, created_at timestamptz default now());
  create table public.post_media(post_id uuid references public.posts on delete cascade, asset_id uuid references public.assets, position smallint, primary key(post_id, position));
  create table public.thread_item_media(asset_id uuid); create table public.post_slides(asset_id uuid);
  create table public.slide_design_assets(asset_id uuid); create table public.canvas_template_assets(asset_id uuid);
  create table public.slide_edit_jobs(post_id uuid, asset_id uuid, status text);
  create table public.credit_reservations(id uuid primary key default gen_random_uuid(), user_id uuid, cost integer, status text default 'reserved');
  create table public.trial_usage(user_id uuid, task text, used integer, primary key(user_id, task));
`)
await db.exec(part(await sql('20261017000000_akun_instagram.sql'), 'create function public.stamp_account()', '\n$$;'))
await db.exec(part(await sql('20261023072311_billing_catalog.sql'), 'create function public.settle_ai_credits('))
await db.exec(part(await sql('20261123000000_free_access_onboarding.sql'), 'create function public.release_trial_use('))
await db.exec(part(await sql('20261220010000_revisi_antrean.sql'), 'create or replace function public.save_post(', '\n$$;'))
await db.exec(await sql('20261228000000_video_editor.sql'))
await db.exec(await sql('20261229000000_video_editor_2.sql'))
await db.exec(await sql('20261230000000_video_editor_3.sql'))
await db.exec('create table public.app_settings (id boolean primary key)')
await db.exec(await sql('20261231000000_video_editor_4.sql'))
await db.exec(await sql('20270101000000_video_editor_5.sql'))
await db.exec(await sql('20270103000000_video_editor_7.sql'))
await db.exec(await sql('20270106000000_sampul_reels.sql'))
await db.exec(await sql('20270107000000_tren_tiktok.sql'))
await db.exec(await sql('20270110000000_pustaka_aset.sql'))
// 20270104000000 rides on the credit tables; of it only what video_trial_expired reads is here.
await db.exec(`alter table public.video_jobs add column charge text;
  create table public.payments(user_id uuid, status text, period_end timestamptz)`)
await db.exec(await sql('20270111000000_komponen_video.sql'))
await db.exec('create trigger delete_user_posts before delete on auth.users for each row execute function public.delete_user_posts()')

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [owner, other] = [id(1), id(2)]
const [photo, foreign, cover] = [id(20), id(21), id(22)]
const one = async (text, values = []) => Object.values((await db.query(text, values)).rows[0] ?? { x: undefined })[0]
const fails = (promise, code) => assert.rejects(promise, (error) => error.message.includes(code))
const doc = (name) => ({ version: 1, name })
for (const user of [owner, other]) {
  await db.query('insert into auth.users values($1)', [user])
  await db.query(`insert into instagram_connections values($1,'ig')`, [user])
}
for (const [asset, user] of [[photo, owner], [cover, owner], [foreign, other]]) await db.query('insert into assets(id,user_id) values($1,$2)', [asset, user])
const file = (n, user = owner, status = 'ready', origin = 'upload') => one(
  `insert into video_assets(id,user_id,account_id,kind,status,origin,storage_path) values($1,$2,'ig','video',$3,$4,$5) returning id`,
  [id(n), user, status, origin, `${user}/files/${n}.mp4`])
const [clip, theirs, pending] = [await file(30), await file(31, other), await file(32, owner, 'processing')]
const create = (media, user = owner) => one(`select create_video_project($1,'ig','Judul',$2,$3)`, [user, doc('a'), media])
const save = (project, revision, media, user = owner, name = 'b') => one(`select save_video_project($1,'ig',$2,$3,$4,$5)`, [user, project, revision, doc(name), media])
const project = await create([photo, clip])

// 1. Access: nobody saves another's project or uses another's file, an unfinished one, or one that doesn't exist.
await fails(create([foreign]), 'invalid_media'); await fails(create([theirs]), 'invalid_media')
await fails(create([pending]), 'invalid_media'); await fails(create([id(99)]), 'invalid_media')
await fails(save(project, 1, [], other), 'project_not_found')
for (const table of ['video_projects', 'video_assets', 'video_project_media', 'video_jobs', 'post_videos']) {
  assert.equal(await one('select relrowsecurity from pg_class where oid = $1::regclass', [`public.${table}`]), true)
  assert.equal(await one(`select has_table_privilege('authenticated', $1, 'select') or has_table_privilege('anon', $1, 'select')`, [`public.${table}`]), false)
}
assert.equal(await one(`select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
  and p.proname like '%video%' and has_function_privilege('authenticated', p.oid, 'execute')`), 0)

// 2. Two tabs: the second save over the same revision is refused and changes nothing.
assert.equal(await save(project, 1, [photo, clip]), 2)
assert.equal(await save(project, 1, [], owner, 'stale'), null)
assert.equal(await one(`select doc->>'name' from video_projects where id=$1`, [project]), 'b')
assert.equal(await one('select count(*)::int from video_project_media where project_id=$1', [project]), 2)

// 3. What a video shows can't be deleted, nor suggested for deletion, until the video lets go of it.
await fails(db.query('delete from assets where id=$1', [photo]), 'foreign key'); await fails(db.query('delete from video_assets where id=$1', [clip]), 'foreign key')
const candidates = async () => (await db.query('select id from storage_cleanup_candidates($1)', [owner])).rows.map((row) => row.id)
assert.deepEqual(await candidates(), [cover])
assert.equal(await save(project, 2, []), 3)
assert.equal((await candidates()).length, 2)

// 4. One render at a time, a daily limit, and no job on someone else's project.
const enqueue = (n, kind, { user = owner, on = project, asset = null, limit = 5, payload = {} } = {}) =>
  one(`select enqueue_video_job($1,$2,'ig',$3,$4,$5,$6,$7)`, [id(n), user, kind, on, asset, payload, limit])
const claim = async (...kinds) => (await db.query('select * from claim_video_job($1)', [kinds])).rows[0] ?? null
const job = async (n) => (await db.query('select * from video_jobs where id=$1', [id(n)])).rows[0]
const silent = (n) => db.query(`update video_jobs set claimed_at = now() - interval '2 minutes' where id=$1`, [id(n)])
assert.equal(await enqueue(100, 'render'), 'queued'); assert.equal(await enqueue(101, 'render'), 'busy')
await fails(enqueue(102, 'render', { user: other }), 'project_not_found')
await fails(enqueue(102, 'media', { user: other, on: null, asset: clip }), 'asset_not_found')
await fails(enqueue(102, 'voice', { limit: 0 }), 'daily_limit')

// 5. Fair turns by kind, and a voice line before the rest.
const project2 = await create([], other)
assert.equal(await claim('reel'), null, 'Only the kinds asked for')
const first = await claim('render')
assert.equal(first.id, id(100)); assert.equal(first.attempts, 1); assert.ok(first.lease)
assert.equal(await enqueue(110, 'reel'), 'queued'); assert.equal(await enqueue(111, 'reel', { user: other, on: project2 }), 'queued')
assert.equal(await enqueue(112, 'voice'), 'queued')
assert.equal((await claim('reel', 'voice')).id, id(112)); assert.equal((await claim('reel', 'voice')).id, id(111))
await fails(save(project, 3, []), 'reel_in_progress')

// 6. A dead worker: credits go back once, the job starts again with a new lease, the old attempt can't land; three times is enough.
const reel = await claim('reel')
assert.equal(reel.id, id(110))
const held = await one('insert into credit_reservations(user_id,cost) values($1,10) returning id', [owner])
await db.query(`insert into trial_usage values($1,'content',2)`, [owner])
await db.query(`update video_jobs set reservation_id=$2, trial_use='content' where id=$1`, [id(110), held])
await silent(110)
const again = await claim('reel')
assert.equal(again.attempts, 2); assert.notEqual(again.lease, reel.lease); assert.equal(again.reservation_id, null)
assert.equal(await one('select status from credit_reservations where id=$1', [held]), 'released')
assert.equal(await one('select used from trial_usage where user_id=$1', [owner]), 1)
const finishReel = (lease, media = [clip]) => db.query(`select finish_video_reel($1,$2,$3,$4,'[]','Keterangan')`, [id(110), lease, doc('reel'), media])
await fails(finishReel(reel.lease), 'generation_cancelled')
assert.equal(await claim('reel'), null, 'A live job is not taken twice')
await silent(110); assert.equal((await claim('reel')).attempts, 3); await silent(110); assert.equal(await claim('reel'), null)
assert.equal((await job(110)).error_code, 'stopped')

// 7. Coba lagi, then the document and the end of the job land together; a file that went missing lands neither.
assert.equal(await one('select retry_video_job($1,$2)', [owner, id(110)]), 'queued')
await fails(one('select retry_video_job($1,$2)', [other, id(110)]), 'job_not_found')
const last = await claim('reel')
await fails(finishReel(last.lease, [id(99)]), 'invalid_media'); assert.equal((await job(110)).status, 'running')
await finishReel(last.lease)
assert.equal((await job(110)).status, 'ready'); assert.equal(await one(`select doc->>'name' from video_projects where id=$1`, [project]), 'reel')

// 8. Cancelled while running: nothing lands, and credits a dead worker held still go back.
const cancel = (n, user = owner) => one('select cancel_video_job($1,$2)', [user, id(n)])
const settle = (n, lease, status, error = null, next = null) => one('select settle_video_job($1,$2,$3,$4,null,$5)', [id(n), lease, status, error, next])
assert.equal(await cancel(111), false, 'Not the other owner’s job'); assert.equal(await cancel(111, other), true)
const held2 = await one('insert into credit_reservations(user_id,cost) values($1,10) returning id', [other])
await db.query('update video_jobs set reservation_id=$2 where id=$1', [id(111), held2])
await silent(111); await claim('reel')
assert.equal((await job(111)).status, 'cancelled'); assert.equal(await one('select status from credit_reservations where id=$1', [held2]), 'released')
assert.equal(await settle(111, first.lease, 'ready'), false)

// 9. A retry waits for its time; a failed upload marks its file.
assert.equal(await enqueue(120, 'media', { on: null, asset: pending }), 'queued'); assert.equal(await enqueue(121, 'media', { on: null, asset: pending }), 'busy')
const media = await claim('media')
assert.equal(await settle(120, media.lease, 'pending', 'busy', new Date(Date.now() + 60_000)), true); assert.equal(await claim('media'), null)
await db.query('update video_jobs set next_attempt_at = now() where id=$1', [id(120)])
assert.equal(await settle(120, (await claim('media')).lease, 'failed', 'not_media'), true)
assert.equal(await one('select error_code from video_assets where id=$1', [pending]), 'not_media')

// 10. A new render replaces the old one, except the file a post still has to publish; one render is one post.
const render = async (n, lease, name) => one('select finish_video_render($1,$2,$3)', [id(n), lease,
  { path: `r/${name}.mp4`, coverPath: `r/${name}.jpg`, durationMs: 9000, width: 1080, height: 1920, bytes: 5 }])
const reelPost = (user = owner) => one(`select save_reel_post($1,'ig',$2,$3,'Halo')`, [user, project, cover])
await fails(reelPost(), 'not_rendered')
assert.deepEqual(await render(100, first.lease, 'one'), [])
const post = await reelPost()
assert.equal(await reelPost(), post, 'The draft is updated, not doubled'); await fails(reelPost(other), 'project_not_found')
await enqueue(130, 'render'); assert.deepEqual(await render(130, (await claim('render')).lease, 'two'), ['r/one.jpg'], 'The post keeps its video')
await db.query(`update posts set status='publishing' where id=$1`, [post]); await fails(reelPost(), 'post_locked')
await db.query(`update posts set status='draft' where id=$1`, [post]); assert.equal(await reelPost(), post)
assert.equal(await one('select storage_path from post_videos where post_id=$1', [post]), 'r/two.mp4')
await db.query(`update posts set status='published' where id=$1`, [post]); await fails(reelPost(), 'already_published')
await enqueue(131, 'render'); await render(131, (await claim('render')).lease, 'three'); assert.notEqual(await reelPost(), post, 'A new render may be a new post')

// 11. Storage: the editor's files count, and only what nothing uses any more is swept, a day later.
const store = (name, age = '2 days') => db.query(`insert into storage.objects(bucket_id,name,metadata,created_at) values('video',$1,'{"size":100}',now()-$2::interval)`, [name, age])
for (const name of [`${owner}/files/30.mp4`, `${owner}/render/lost.mp4`, 'r/three.mp4', 'r/two.mp4']) await store(name)
await store(`${owner}/render/new.mp4`, '1 hour'); await store('library/mus-01.m4a')
await store(`${owner}/cover/used.jpg`); await db.query(`update video_projects set cover=$2 where id=$1`, [project, { path: `${owner}/cover/used.jpg` }])
assert.equal(Number(await one('select storage_used($1)', [owner])), 400)
assert.deepEqual((await db.query('select * from video_lost_objects(50)')).rows.map((row) => row.video_lost_objects), [`${owner}/render/lost.mp4`])
const voice = await file(40, owner, 'ready', 'voice'); await file(41, owner, 'ready', 'voice'); await file(42, owner, 'ready', 'upload'); const used = await file(43, owner, 'ready', 'voice')
await db.query(`update video_assets set created_at = now() - interval '2 days' where id <> $1`, [id(41)])
await save(project, 4, [used]); await file(44, owner, 'ready', 'ai'); await db.query(`update video_assets set created_at = now() - interval '2 days' where id = $1`, [id(44)])
assert.deepEqual((await db.query('select id from video_unused_assets(50)')).rows.map((row) => row.id), [pending, voice])

// 12. A picture by AI has one job for its file; a file may be listened to in two places at once.
const drawing = await file(45, owner, 'processing', 'ai'); await file(46, owner, 'ready', 'music')
assert.equal(await enqueue(70, 'image', { on: null, asset: drawing }), 'queued'); assert.equal(await enqueue(71, 'image', { on: null, asset: drawing }), 'busy')
assert.equal(await enqueue(72, 'subtitle', { on: null, asset: used }), 'queued'); assert.equal(await enqueue(73, 'subtitle', { on: null, asset: used }), 'queued')

// 13. Two tabs ask for a Reels of the same story: one job. Another story, or another owner's, is its own.
const story = { trendId: 'kopi' }
const [tab1, tab2, tab3] = [await create([]), await create([]), await create([], other)]
const presses = await Promise.all([enqueue(200, 'reel', { on: tab1, payload: story, limit: 50 }), enqueue(201, 'reel', { on: tab2, payload: story, limit: 50 })])
assert.deepEqual(presses, ['queued', 'busy'])
assert.equal(await enqueue(202, 'reel', { user: other, on: tab3, payload: story, limit: 50 }), 'queued')
assert.equal(await enqueue(203, 'reel', { on: tab2, payload: { trendId: 'teh' }, limit: 50 }), 'queued')

// 14. Coba lagi after a cancel: the job waits for the cancelled attempt, whose credits go back once; the new one holds its own.
const retry = (n, user = owner) => one('select retry_video_job($1,$2)', [user, id(n)])
const hold = async (n, lease) => {
  const reservation = await one('insert into credit_reservations(user_id,cost) values($1,10) returning id', [owner])
  await db.query('update video_jobs set reservation_id=$3 where id=$1 and lease=$2', [id(n), lease, reservation])
  return reservation
}
const credit = (reservation) => one('select status from credit_reservations where id=$1', [reservation])
await cancel(202, other); await cancel(203)
const try1 = await claim('reel'); assert.equal(try1.id, id(200))
const hold1 = await hold(200, try1.lease)
assert.equal(await cancel(200), true); await fails(retry(200, other), 'job_not_found')
assert.equal(await retry(200), 'queued'); assert.equal(await retry(200), 'repeat', 'Pressed twice')
assert.equal(await claim('reel'), null, 'The cancelled attempt still holds it')
await db.query('select settle_ai_credits($1,$2,false)', [hold1, owner]) // What the cancelled attempt does when it notices.
assert.equal(await settle(200, try1.lease, 'pending'), false)
const try2 = await claim('reel')
assert.equal(try2.id, id(200)); assert.notEqual(try2.lease, try1.lease); assert.equal(try2.reservation_id, null)
const hold2 = await hold(200, try2.lease)
assert.deepEqual([await credit(hold1), await credit(hold2)], ['released', 'reserved'])
// The worker died with the cancelled attempt: after 90 seconds the sweep lets go for it, once.
await cancel(200); assert.equal(await retry(200), 'queued'); await silent(200)
const try3 = await claim('reel')
assert.equal(try3.id, id(200)); assert.equal(try3.reservation_id, null); assert.equal(await credit(hold2), 'released')
// The story is taken by another project meanwhile; and cancelling and retrying has an end.
await cancel(200); await settle(200, try3.lease, 'pending')
assert.equal(await enqueue(204, 'reel', { on: tab2, payload: story, limit: 50 }), 'queued'); assert.equal(await retry(200), 'busy'); await cancel(204)
for (let n = 3; n <= 5; n++) { assert.equal(await retry(200), 'queued'); await cancel(200) }
await fails(retry(200), 'daily_limit')
await db.query(`update video_jobs set created_at = now() - interval '25 hours' where id=$1`, [id(200)]); assert.equal(await retry(200), 'queued')

// 14b. Script first: before the migration nothing knows the kind; after it one story is written or filmed, never both at once.
await fails(enqueue(210, 'script', { on: tab2, payload: { trendId: 'naskah' } }), 'video_jobs_kind_check')
await db.exec(await sql('20270108000000_naskah_dulu.sql'))
const told = { trendId: 'naskah' }
assert.equal(await enqueue(210, 'script', { on: tab2, payload: told }), 'queued')
assert.equal(await enqueue(211, 'reel', { on: tab2, payload: told, limit: 50 }), 'busy', 'The script is not there yet')
assert.equal(await enqueue(211, 'script', { on: tab1, payload: told }), 'busy', 'The same story in another tab')
const writing = await claim('script')
assert.equal(writing.id, id(210)); assert.equal(await settle(210, writing.lease, 'ready'), true)
assert.equal(await enqueue(212, 'reel', { on: tab2, payload: told, limit: 50 }), 'queued')
assert.equal(await enqueue(213, 'script', { on: tab2, payload: told }), 'busy', 'No new script under a reel being made')
await cancel(212)
await fails(enqueue(213, 'script', { on: tab2, payload: told, limit: 1 }), 'daily_limit')

// 15. The editor starts closed to everyone but testers, so do Reels from a story and publishing, and no switch takes another word.
await db.query('insert into app_settings (id) values (true)')
assert.equal(await one('select video_access from app_settings'), 'test')
await fails(db.query(`update app_settings set video_access='semua'`), 'video_access')
assert.equal(await one('select reel_access from app_settings'), 'test')
await fails(db.query(`update app_settings set reel_access='semua'`), 'reel_access')
assert.equal(await one('select reel_publish from app_settings'), 'test')
await fails(db.query(`update app_settings set reel_publish='semua'`), 'reel_publish')
assert.equal(await one('select stock_access from app_settings'), 'test')
await fails(db.query(`update app_settings set stock_access='semua'`), 'stock_access')

// 16. A kept component holds the owner's own files only, keeps them from being deleted, and goes without taking them.
const shown = await file(60)
const keep = (user, media, name = 'Judul') => one('select save_video_component($1,$2,$3,$4,$5)', [user, 'ig', name, { kind: 'group' }, media])
await fails(keep(owner, [foreign]), 'invalid_media')
await fails(keep(owner, [await file(61, owner, 'processing')]), 'invalid_media')
await fails(keep(owner, [], ''), 'video_components_name_check')
const kept = await keep(owner, [photo, shown])
assert.equal(await one('select count(*)::int from video_project_media where component_id=$1', [kept]), 2)
await fails(db.query('delete from video_assets where id=$1', [shown]), 'video_project_media')
await fails(db.query('insert into video_project_media (video_asset_id) values ($1)', [shown]), 'video_project_media_holder')
await db.query(`insert into video_components (user_id, account_id, name, media) select $1, 'ig', 'x', '{}' from generate_series(1, 99)`, [owner])
await fails(keep(owner, []), 'too_many_components')
// The sweep after a free trial leaves a file that a component still shows.
const tried = await create([shown])
await db.query(`insert into video_jobs (id, user_id, account_id, kind, project_id, status, charge, finished_at) values (gen_random_uuid(),$1,'ig','render',$2,'ready','trial', now() - interval '30 days')`, [owner, tried])
const swept = () => one('select asset_ids from video_trial_expired(7, 10) where id=$1', [tried])
assert.deepEqual(await swept(), [])
await db.query('delete from video_components where id=$1', [kept])
assert.deepEqual(await swept(), [shown])
await db.query('delete from video_projects where id=$1', [tried])
assert.equal(await one('select count(*)::int from video_assets where id=$1', [shown]), 1)
await db.query(`delete from video_components where user_id=$1`, [owner])
await keep(owner, [photo, shown])

// 17. Deleting the project or the whole account takes everything along; a scheduled post keeps its video.
await db.query('delete from video_projects where id=$1', [project])
assert.equal(await one('select count(*)::int from post_videos where project_id is null'), 2)
await create([photo, shown])
await db.query('delete from auth.users where id=$1', [owner])
assert.equal(await one('select count(*)::int from video_assets where user_id=$1', [owner]), 0)
// 18. Viral di TikTok: a film is known once, what is kept has its words, and a deleted account takes only its own marks along.
const trend = await one(`insert into tiktok_trends (video_id, maker, title, angle, likes, posted_at, kept) values ('7300000000000000001', 'rina.id', 'Judul', 'Sudut', 9000, now(), true) returning id`)
await fails(db.query(`insert into tiktok_trends (video_id, maker, title, angle, likes, posted_at, kept) values ('7300000000000000001', 'x', 'a', 'b', 1, now(), true)`), 'tiktok_trends_video_id_key')
await fails(db.query(`insert into tiktok_trends (video_id, maker, likes, posted_at, kept) values ('7300000000000000002', 'x', 1, now(), true)`), 'tiktok_trends_kept_filled')
await fails(db.query(`insert into tiktok_trends (video_id, maker, likes, posted_at, kept, thumb_url) values ('7300000000000000002', 'x', 1, now(), false, 'https://jahat.test/a')`), 'thumb_url')
await db.query('insert into auth.users (id) values ($1)', [id(900)])
await db.query(`insert into tiktok_trend_fits (user_id, account_id, trend_id, hidden) values ($1, 'ig', $2, true)`, [id(900), trend])
await db.query('delete from auth.users where id=$1', [id(900)])
assert.deepEqual([await one('select count(*)::int from tiktok_trend_fits'), await one('select count(*)::int from tiktok_trends')], [0, 1])
for (const table of ['tiktok_trends', 'tiktok_trend_runs', 'tiktok_trend_fits']) assert.equal(await one('select relrowsecurity from pg_class where relname=$1', [table]), true)

// 19. Uploads: the landing place refuses what is too large by itself, only what was left behind is swept, and the public roles hold no rights, now or later.
await db.exec('create table before_lock (id int); grant all on before_lock to anon, authenticated')
await db.exec(await sql('20270114000000_unggahan_aman.sql'))
assert.deepEqual((await db.query(`select public, file_size_limit::int as bytes from storage.buckets where id='unggah'`)).rows, [{ public: false, bytes: 20 * 1024 * 1024 }])
await db.exec(`insert into storage.objects(bucket_id, name, created_at) values ('unggah', 'a/old', now() - interval '4 hours'), ('unggah', 'a/new', now() - interval '2 hours'), ('video', 'a/kept', now() - interval '4 hours')`)
assert.deepEqual((await db.query('select stale_uploads(10) as name')).rows.map((row) => row.name), ['a/old'])
await db.exec(`create table after_lock (id int); create function after_call() returns int language sql as 'select 1'`)
for (const role of ['anon', 'authenticated']) {
  for (const table of ['before_lock', 'after_lock', 'video_assets']) assert.equal(await one('select has_table_privilege($1, $2, $3)', [role, `public.${table}`, 'select, insert, update, delete']), false)
  for (const call of ['stale_uploads(integer)', 'after_call()']) assert.equal(await one(`select has_function_privilege($1, $2, 'execute')`, [role, `public.${call}`]), false)
}
assert.equal(await one(`select has_function_privilege('service_role', 'public.stale_uploads(integer)', 'execute') and has_table_privilege('service_role', 'public.video_assets', 'select')`), true)
console.log('Video: akses, dua tab, antrean, kredit, batal, coba lagi, render, dan posting Reels lolos.')
