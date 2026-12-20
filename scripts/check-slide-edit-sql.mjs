// The queue of slide revisions, run against isolated PostgreSQL (PGlite), never a customer's database.
// node scripts/check-slide-edit-sql.mjs <pglite-module>/dist/index.js
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const sql = (name) => readFile(`supabase/migrations/${name}`, 'utf8')
/** One function of an applied migration, up to the line that closes it. */
const part = (text, start) => {
  const from = text.indexOf(start)
  return text.slice(from, text.indexOf('end $$;', from) + 7)
}
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table public.posts(id uuid primary key, user_id uuid, account_id text, caption text default '', status text default 'draft',
    ig_container_id text, scheduled_at timestamptz, next_attempt_at timestamptz, attempt_count integer default 0, last_error text,
    locked_at timestamptz, updated_at timestamptz default now(), instagram_enabled boolean default true);
  create table public.assets(id uuid primary key, user_id uuid, account_id text, kind text default 'image');
  create table public.post_media(post_id uuid, asset_id uuid, position smallint, primary key(post_id, position));
  create table public.post_slides(id uuid primary key default gen_random_uuid(), user_id uuid, post_id uuid, position smallint,
    headline text, scene text, format text, role text, reference_image_id uuid, reference_id uuid, product_group_id uuid,
    include_logo boolean, example text, status text, asset_id uuid, lease uuid, claimed_at timestamptz, error text);
  create table public.brand_reference_images(id uuid, reference_id uuid, user_id uuid);
  create table public.asset_groups(id uuid, user_id uuid, category text);
  create table public.content_jobs(post_id uuid, user_id uuid, account_id text, status text, lease uuid);
  create table public.instagram_connections(user_id uuid, instagram_user_id text, status text);
  create table public.credit_reservations(id uuid primary key default gen_random_uuid(), user_id uuid, cost integer, status text default 'reserved');
  create table public.trial_usage(user_id uuid, task text, used integer, primary key(user_id, task));
`)
const cancel = await sql('20261025010000_cancel_content_generation.sql')
const billing = await sql('20261023072311_billing_catalog.sql')
const trial = await sql('20261123000000_free_access_onboarding.sql')
await db.exec(cancel.slice(cancel.indexOf('create table public.slide_edit_jobs'), cancel.indexOf('create index slide_edit_jobs_post_idx')))
await db.exec(part(cancel, 'create function public.begin_slide_edit('))
await db.exec(part(cancel, 'create function public.finish_slide_edit('))
await db.exec(part(billing, 'create function public.settle_ai_credits('))
await db.exec(part(trial, 'create function public.release_trial_use('))
await db.exec(await sql('20261121010000_aset_semua_kategori.sql').then((text) => {
  const from = text.indexOf('CREATE OR REPLACE FUNCTION public.replace_slide(')
  return text.slice(from, text.indexOf('$function$;', from) + 11)
}))
await db.exec(await sql('20261220010000_revisi_antrean.sql'))

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [owner, other] = [id(1), id(2)]
const [post, post2] = [id(10), id(11)]
const [a1, a2, a3, b1, fresh] = [id(20), id(21), id(22), id(23), id(24)]
const one = async (text, values = []) => Object.values((await db.query(text, values)).rows[0] ?? { x: undefined })[0]
const fails = (promise, code) => assert.rejects(promise, (error) => error.message.includes(code))
for (const user of [owner, other]) await db.query('insert into auth.users values($1)', [user])
for (const [p, u] of [[post, owner], [post2, other]]) await db.query(`insert into posts(id,user_id,account_id) values($1,$2,'ig')`, [p, u])
for (const asset of [a1, a2, a3, fresh]) await db.query('insert into assets(id,user_id) values($1,$2)', [asset, owner])
await db.query('insert into assets(id,user_id) values($1,$2)', [b1, other])
for (const [p, asset, position] of [[post, a1, 0], [post, a2, 1], [post, a3, 2], [post2, b1, 0]]) {
  await db.query('insert into post_media(post_id,asset_id,position) values($1,$2,$3)', [p, asset, position])
}
const enqueue = (job, asset, user = owner, on = post) =>
  one(`select enqueue_slide_edit($1,'ig',$2,$3,$4,'{"instruction":"x"}')`, [user, on, asset, job])
const claim = async () => (await db.query('select * from claim_slide_edit()')).rows[0] ?? null
const row = async (job) => (await db.query('select * from slide_edit_jobs where id=$1', [job])).rows[0]
const silent = (job) => db.query(`update slide_edit_jobs set claimed_at = now() - interval '2 minutes' where id=$1`, [job])
const finish = (job, lease, from, to) => db.query('select finish_slide_edit($1,$2,$3)',
  [owner, job, { lease, oldAssetId: from, newAssetId: to, headline: 'h', scene: 's', format: '4:5', includeLogo: false }])

// 1. One click, one job: the same click twice and a second click on the slide start nothing new.
assert.equal(await enqueue(id(100), a1), 'queued')
assert.equal(await enqueue(id(100), a1), 'repeat')
assert.equal(await enqueue(id(101), a1), 'busy')
assert.equal(await enqueue(id(102), a2), 'queued', 'Another slide of the post is free')
await fails(enqueue(id(103), b1), 'slide_not_found')
await fails(enqueue(id(103), a1, other), 'post_locked')
await fails(enqueue(id(100), b1, other, post2), 'duplicate key')
assert.equal((await row(id(100))).user_id, owner, 'An id of someone else is neither answered for nor taken over')
assert.equal(await one('select count(*)::int from slide_edit_jobs'), 2)

// 2. The photos cannot be replaced, nor the post scheduled, while a revision waits or runs.
const save = (assets) => db.query(`select save_post($1,$2,'c','draft',null,$3)`, [owner, post, assets])
await fails(save([a1, a2, a3]), 'edit_in_progress')
assert.match(await (await sql('20261220010000_revisi_antrean.sql')).split('function public.schedule_sigap_post')[1], /status in \('pending', 'running'\)/)

// 3. Fair turns: the other owner's one revision goes before the first owner's second.
const first = await claim()
assert.equal(first.id, id(100)); assert.equal(first.status, 'running'); assert.equal(first.attempts, 1); assert.ok(first.lease)
assert.equal(await enqueue(id(104), b1, other, post2), 'queued')
assert.equal((await claim()).id, id(104))
assert.equal((await claim()).id, id(102))
assert.equal(await claim(), null)

// 4. The worker dies: what it held goes back once, and the job waits again with a new lease; the old attempt can't land.
const reservation = await one('insert into credit_reservations(user_id,cost) values($1,10) returning id', [owner])
await db.query(`insert into trial_usage values($1,'revision',2)`, [owner])
await db.query(`update slide_edit_jobs set reservation_id=$2, trial_use='revision' where id=$1`, [id(100), reservation])
await silent(id(100))
const again = await claim()
assert.equal(again.id, id(100)); assert.equal(again.attempts, 2); assert.notEqual(again.lease, first.lease)
assert.equal(await one('select status from credit_reservations where id=$1', [reservation]), 'released')
assert.equal(await one('select used from trial_usage where user_id=$1', [owner]), 1)
assert.equal(again.reservation_id, null); assert.equal(again.trial_use, null)
await fails(finish(id(100), first.lease, a1, fresh), 'generation_cancelled')
assert.equal(await claim(), null, 'A live job is not taken twice')

// 5. After three attempts it ends as failed instead of looping, and Coba lagi starts it over.
await silent(id(100)); assert.equal((await claim()).attempts, 3)
await silent(id(100)); assert.equal(await claim(), null)
assert.equal((await row(id(100))).status, 'failed'); assert.equal((await row(id(100))).error_code, 'stopped')
const retry = (job) => one(`select retry_slide_edit($1,'ig',$2)`, [owner, job])
assert.equal(await retry(id(100)), 'queued'); assert.equal(await retry(id(100)), 'repeat')

// 6. The result takes the old image's place, and the photos can be saved again afterwards.
const last = await claim()
assert.equal(last.attempts, 1)
await finish(id(100), last.lease, a1, fresh)
assert.equal(await one('select asset_id from post_media where post_id=$1 and position=0', [post]), fresh)
assert.equal((await row(id(100))).status, 'ready'); assert.equal((await row(id(100))).result_asset_id, fresh)
await fails(retry(id(100)), 'slide_not_found')

// 7. Cancelled while running: the attempt can't land, and one whose worker died still gives its quota back.
const held = await one('insert into credit_reservations(user_id,cost) values($1,10) returning id', [owner])
await db.query('update slide_edit_jobs set reservation_id=$2 where id=$1', [id(102), held])
const cancelEdit = (job, on = post) => one(`select cancel_generation($1,'ig',$2,'edit',$3)`, [owner, on, job])
assert.equal(await cancelEdit(id(102)), true)
await fails(finish(id(102), (await row(id(102))).lease, a2, a2), 'generation_cancelled')
await silent(id(102)); assert.equal(await claim(), null)
assert.equal((await row(id(102))).status, 'cancelled'); assert.equal((await row(id(102))).lease, null)
assert.equal(await one('select status from credit_reservations where id=$1', [held]), 'released')
// A waiting one is cancelled too, and a cancellation that came before the click wins.
assert.equal(await enqueue(id(105), a2), 'queued'); await cancelEdit(id(105)); assert.equal(await claim(), null)
await cancelEdit(id(106)); assert.equal(await enqueue(id(106), a2), 'cancelled')

// 8. A revision that waits for its next try is not taken early.
assert.equal(await enqueue(id(107), a3), 'queued')
await db.query(`update slide_edit_jobs set next_attempt_at = now() + interval '1 minute' where id=$1`, [id(107)])
assert.equal(await claim(), null)

// 9. Work inside a request (Pisah ajaib) keeps working, doesn't block the photos, and ends when its request died.
await db.query(`update slide_edit_jobs set status='cancelled' where id=$1`, [id(107)])
assert.equal(await one(`select begin_slide_edit($1,'ig',$2,$3)`, [owner, post, id(108)]), true)
assert.equal(await claim(), null); assert.equal((await row(id(108))).status, 'running')
await db.query(`update slide_edit_jobs set created_at = now() - interval '16 minutes' where id=$1`, [id(108)])
await claim(); assert.equal((await row(id(108))).status, 'failed')

await save([fresh, a2, a3])
assert.equal(await one('select count(*)::int from post_media where post_id=$1', [post]), 3, 'The photos can be saved again')

// 10. The rollback of PR #75: what still waits is cancelled, so the old site can save the photos again.
assert.equal(await enqueue(id(109), a2), 'queued')
await fails(save([fresh, a2, a3]), 'edit_in_progress')
await db.exec(`update slide_edit_jobs set status = 'cancelled' where asset_id is not null and status in ('pending', 'running')`)
await save([fresh, a2, a3])

console.log('slide edit queue: ok')
