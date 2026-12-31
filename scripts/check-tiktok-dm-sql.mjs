// TikTok DMs and Auto DM rules in the database, run against isolated PostgreSQL (PGlite), never a customer's database.
// node scripts/check-tiktok-dm-sql.mjs <pglite-module>/dist/index.js
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const sql = (name) => readFile(`supabase/migrations/${name}`, 'utf8')
/** The newest definition of one function, from the migration that wrote it. */
const functionFrom = async (name, fn) => {
  const found = (await sql(name)).match(new RegExp(`create (?:or replace )?function public\\.${fn}\\([\\s\\S]*?\\$\\$;`))
  assert.ok(found, `${fn} in ${name}`)
  return found[0]
}
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table public.instagram_connections(user_id uuid primary key, instagram_user_id text, status text default 'active',
    scopes text[] default array['instagram_business_manage_messages', 'instagram_business_manage_comments'],
    dms_watched_at timestamptz, dms_polled_at timestamptz, comments_polled_at timestamptz);
  create table public.facebook_connections(user_id uuid);
  create table public.threads_connections(user_id uuid);
  create table public.tiktok_connections(user_id uuid);
  create table public.post_tiktok(user_id uuid, status text, due_at timestamptz, next_attempt_at timestamptz, updated_at timestamptz);
  create table public.payments(user_id uuid, status text, period_start timestamptz, period_end timestamptz);
  create table public.auto_dm_rules(user_id uuid, account_id text, is_active boolean);
  create table public.dm_conversations(user_id uuid, igsid text, account_id text, username text, name text, last_text text,
    last_from_customer boolean, last_message_at timestamptz, last_incoming_at timestamptz, updated_at timestamptz default now(),
    primary key (user_id, igsid));
  create table public.dm_messages(user_id uuid, mid text, igsid text, account_id text, from_customer boolean, text text,
    sent_at timestamptz, primary key (user_id, mid));
  create function public.draft_scheduled_posts(p_user_id uuid, p_account text) returns integer language sql as 'select 0';
`)
await db.exec(await functionFrom('20261016040000_multi_user.sql', 'record_dm_message'))

const user = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
await db.exec(`
  insert into auth.users values ('${user}'), ('${other}');
  insert into public.instagram_connections(user_id, instagram_user_id) values ('${user}', 'ig1');
  insert into public.auto_dm_rules values ('${user}', 'ig1', true);
  insert into public.dm_conversations(user_id, igsid) values ('${user}', 'old');
`)
await db.exec(await sql('20270113000000_dm_tiktok.sql'))

// What was there before stays Instagram's.
const conversation = async (id) => (await db.query('select * from public.dm_conversations where igsid = $1', [id])).rows[0]
assert.equal((await conversation('old')).platform, 'instagram')
await assert.rejects(db.exec(`update public.auto_dm_rules set platform = 'threads'`), /check constraint/)

// A TikTok message lands in the inbox as TikTok's, once, and a later event without a name keeps the name.
const record = async (mid, thread, username, fromCustomer, text, at) =>
  (await db.query('select public.record_tiktok_message($1, $2, $3, $4, $5, $6, $7, $8) as stored',
    [user, mid, 'tt1', thread, username, fromCustomer, text, at])).rows[0].stored
assert.equal(await record('m1', 'thread-1', 'budi', true, 'harga?', '2026-12-31T01:00:00Z'), true)
assert.equal(await record('m1', 'thread-1', 'budi', true, 'harga?', '2026-12-31T01:00:00Z'), false)
assert.equal(await record('m2', null, null, false, 'Rp25.000', '2026-12-31T01:01:00Z'), true)
const stored = await conversation('tt1')
assert.deepEqual([stored.platform, stored.thread_id, stored.username], ['tiktok', 'thread-1', 'budi'])
assert.equal(stored.last_incoming_at.toISOString(), '2026-12-31T01:00:00.000Z')
assert.equal((await db.query('select count(*)::int as n from public.dm_messages')).rows[0].n, 2)

// Only a rule for Instagram makes the worker look there.
const polled = async (fn) => {
  await db.exec('update public.instagram_connections set dms_polled_at = null, comments_polled_at = null')
  return (await db.query(`select * from public.${fn}() as t`)).rows[0]
}
assert.equal((await polled('claim_dm_poll')).user_id, user)
assert.equal((await polled('claim_comment_poll')).t, user)
await db.exec(`update public.auto_dm_rules set platform = 'tiktok'`)
assert.equal(await polled('claim_dm_poll'), undefined)
assert.equal((await polled('claim_comment_poll')).t, null)

// One TikTok account per user, and Putuskan Instagram ends that login too.
const connect = (who, openId) => db.query(`insert into public.tiktok_dm_connections(user_id, account_id, open_id, display_name,
  access_token_enc, refresh_token_enc, token_expires_at, refresh_expires_at) values ($1, 'ig1', $2, 'Kopi Senja', 'x', 'y', now(), now())`, [who, openId])
await connect(user, 'open-1')
await assert.rejects(connect(other, 'open-1'), /unique/)
await db.query('select public.disconnect_instagram($1)', [user])
assert.equal((await db.query('select count(*)::int as n from public.tiktok_dm_connections')).rows[0].n, 0)
assert.equal((await conversation('tt1')).platform, 'tiktok')

// Nobody but the server reads the logins or writes messages.
const allowed = async (query) => (await db.query(`select ${query} as ok`)).rows[0].ok
assert.equal(await allowed(`has_table_privilege('authenticated', 'public.tiktok_dm_connections', 'select')`), false)
const RECORD = 'public.record_tiktok_message(uuid, text, text, text, text, boolean, text, timestamptz)'
assert.equal(await allowed(`has_function_privilege('authenticated', '${RECORD}', 'execute')`), false)
assert.equal(await allowed(`has_function_privilege('service_role', '${RECORD}', 'execute')`), true)

console.log('TikTok DM SQL: OK')
