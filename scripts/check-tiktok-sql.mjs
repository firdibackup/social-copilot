// A post's TikTok version in the database, run against isolated PostgreSQL (PGlite), never a customer's database.
// node scripts/check-tiktok-sql.mjs <pglite-module>/dist/index.js
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table public.posts(id uuid primary key, user_id uuid, account_id text, caption text default '', status text default 'draft',
    scheduled_at timestamptz, updated_at timestamptz default now());
  create table public.post_media(post_id uuid);
  create table public.post_videos(post_id uuid);
  create table public.instagram_connections(user_id uuid, instagram_user_id text);
  create table public.facebook_connections(user_id uuid);
  create table public.threads_connections(user_id uuid);
  create function public.draft_scheduled_posts(p_user_id uuid, p_account text) returns integer language sql as $$
    with d as (update public.posts set status = 'draft' where user_id = p_user_id and status = 'scheduled' returning 1)
    select count(*)::integer from d; $$;
`)
for (const file of ['20270112000000_tiktok', '20270113000000_jadwal_video', '20270115000000_caption_tiktok']) await db.exec(await readFile(`supabase/migrations/${file}.sql`, 'utf8'))

const user = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
const post = '00000000-0000-4000-8000-00000000000a'
const reel = '00000000-0000-4000-8000-00000000000b'
await db.exec(`
  insert into auth.users values ('${user}'), ('${other}');
  insert into public.posts(id, user_id, account_id, caption) values ('${post}', '${user}', 'ig1', 'Kopi Senja'), ('${reel}', '${user}', 'ig1', '');
  insert into public.post_videos values ('${reel}');
`)
const save = (over = {}) => {
  const o = { user, post, privacy: 'SELF_ONLY', content: false, now: false, ...over }
  return db.query('select public.save_post_tiktok($1, $2, $3, $4, false, false, $5, false, $6)', [o.user, o.post, 'Judul', o.privacy, o.content, o.now])
}
const row = async () => (await db.query('select * from public.post_tiktok where post_id = $1', [post])).rows[0]
const claim = async () => (await db.query('select * from public.claim_due_tiktok()')).rows[0]
const settle = (...args) => db.query('select public.settle_tiktok($1, $2, $3, $4, $5, $6)', [post, ...args])
const setPost = (status, at = null) => db.query('update public.posts set status = $1, scheduled_at = $2 where id = $3', [status, at, post])

// Whose post, which kind, and TikTok's own rule about a private paid partnership.
await assert.rejects(save({ user: other }), /not_found/)
// A video may go too. A site from before the two video choices leaves them out: off.
await db.query("select public.save_post_tiktok($1, $2, '', 'SELF_ONLY', false, false, false, true, false, true, false)", [user, reel])
const videoRow = async () => (await db.query('select allow_duet, allow_stitch from public.post_tiktok where post_id = $1', [reel])).rows[0]
assert.deepEqual(await videoRow(), { allow_duet: true, allow_stitch: false })
await save({ post: reel })
assert.deepEqual(await videoRow(), { allow_duet: false, allow_stitch: false })
await db.query('delete from public.post_tiktok where post_id = $1', [reel])
await assert.rejects(save({ content: true }), /check constraint/)
await assert.rejects(save({ now: true }), /tiktok_not_out/)

// A text of its own for TikTok goes out in place of the post's; saving without one follows the post again.
const claimText = async (caption) => {
  await db.query("select public.save_post_tiktok($1, $2, '', 'SELF_ONLY', false, false, false, false, false, false, false, $3)", [user, post, caption])
  await db.query("update public.post_tiktok set due_at = now() - interval '1 minute' where post_id = $1", [post])
  const { caption: sent } = (await db.query('select * from public.claim_due_tiktok()')).rows[0]
  await db.query('delete from public.post_tiktok where post_id = $1', [post])
  return sent
}
assert.equal(await claimText('Khusus TikTok #kopi'), 'Khusus TikTok #kopi')
assert.equal(await claimText(''), '', 'an emptied text stays empty')
assert.equal(await claimText(null), 'Kopi Senja')

// A draft waits; its schedule arms it, cancelling disarms it.
await save()
assert.equal((await row()).due_at, null)
assert.equal(await claim(), undefined)
await setPost('scheduled', '2020-01-01T00:00:00Z')
assert.equal((await row()).due_at.toISOString(), '2020-01-01T00:00:00.000Z')
await setPost('cancelled')
assert.equal((await row()).due_at, null)

// One worker gets it, once; meanwhile the owner can't change it.
await setPost('scheduled', '2020-01-01T00:00:00Z')
const claimed = await claim()
assert.equal(claimed.caption, 'Kopi Senja')
assert.equal(claimed.attempt_count, 1)
assert.equal(await claim(), undefined)
await assert.rejects(save(), /tiktok_locked/)

// A crashed worker's claim comes back after 10 minutes, still knowing that TikTok was asked.
await db.query(`update public.post_tiktok set sent_at = now(), publish_id = 'p1', locked_at = now() - interval '11 minutes'`)
assert.equal((await claim()).publish_id, 'p1')

// A failure whose outcome is unknown keeps publish_id through Coba lagi; a certain one clears it.
await settle('failed', 'belum pasti', null, null, false)
await setPost('published')
await assert.rejects(save({ now: true }), /tiktok_no_photo/)
await db.query('insert into public.post_media values ($1)', [post])
await save({ now: true })
assert.deepEqual([(await row()).publish_id, (await row()).sent_at], ['p1', null])
await claim()
await settle('failed', 'ditolak', null, null, true)
assert.equal((await row()).publish_id, null)
await save({ now: true })
await claim()
await settle('published', null, null, 'https://www.tiktok.com/@kopisenja/photo/1', false)
assert.equal((await row()).status, 'published')
await assert.rejects(save({ now: true }), /tiktok_locked/)
await setPost('scheduled', '2020-01-02T00:00:00Z')
assert.equal((await row()).status, 'published', 'a post already on TikTok is never armed again')

// Disconnecting Instagram frees the TikTok account for someone else.
const connect = (id) => db.query(`insert into public.tiktok_connections(user_id, account_id, open_id, display_name, access_token_enc,
  refresh_token_enc, token_expires_at, refresh_expires_at) values ($1, 'ig1', 'open', 'Kopi Senja', 'a', 'r', now(), now())`, [id])
await connect(user)
await assert.rejects(connect(other), /unique/)
await db.query('select public.disconnect_instagram($1)', [user])
await connect(other)

// Nobody but the server reads the tokens.
await db.exec('set role anon')
await assert.rejects(db.query('select * from public.tiktok_connections'), /permission denied/)
await assert.rejects(db.query('select * from public.claim_due_tiktok()'), /permission denied/)
console.log('ok: tiktok sql')
