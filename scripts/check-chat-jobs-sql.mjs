// Mimo's queue and the uses it gives back, run against isolated PostgreSQL (PGlite), never a customer's database.
// node scripts/check-chat-jobs-sql.mjs <pglite-module>/dist/index.js
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const sql = (name) => readFile(`supabase/migrations/${name}.sql`, 'utf8')
const USER = '11111111-1111-4111-8111-111111111111'
const billing = await sql('20261023072311_billing_catalog')
const release = billing.indexOf('create function public.release_sigap_daily_usage(')
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table public.chat_sessions(id uuid primary key default gen_random_uuid());
  create table public.chat_messages(id uuid primary key default gen_random_uuid());
  create table public.sigap_daily_usage(user_id uuid, day date, task text, used integer, primary key(user_id, day, task));
  ${billing.slice(release, billing.indexOf('end $$;', release) + 7)}
`)
for (const name of ['20261124000000_chat_jobs', '20261220020000_mimo_mengalir', '20261220030000_stabil_50_pengguna']) await db.exec(await sql(name))
await db.exec(`insert into auth.users values ('${USER}'); insert into chat_messages default values;
  insert into sigap_daily_usage values ('${USER}', '1970-01-01', 'chat', 5), ('${USER}', '2026-12-20', 'chat', 1)`)

const one = async (text, args) => (await db.query(text, args)).rows[0]
const session = async () => (await one('insert into chat_sessions default values returning id')).id
const ask = async (id, day) => (await one(
  `insert into chat_jobs(user_id, account_id, session_id, user_message_id, payload, usage_day)
   select $1, 'ig', $2, id, '{}', $3 from chat_messages returning id`, [USER, id, day])).id
const used = async (day) => (await one('select used from sigap_daily_usage where user_id = $1 and day = $2', [USER, day]))?.used ?? 0
const end = (id, status) => db.query(`update chat_jobs set status = $2 where id = $1 and status = 'running'`, [id, status])
const claim = () => one('select * from claim_chat_job()')
const silent = (id) => db.query(`update chat_jobs set claimed_at = now() - interval '2 minutes' where id = $1`, [id])

// A failed answer gives its use back once, on the day it was counted; an answered one keeps it.
const first = await session()
const failed = await ask(first, '1970-01-01')
await assert.rejects(ask(first, '1970-01-01'), /chat_jobs_one_active/)
await claim()
await end(failed, 'failed')
await end(failed, 'failed')
assert.equal(await used('1970-01-01'), 4)
const answered = await ask(first, '1970-01-01')
await claim()
await end(answered, 'done')
assert.equal(await used('1970-01-01'), 4)
assert.equal(await used('2026-12-20'), 1)

// A worker that died twice: claim_chat_job gives the job up, and the use comes back too.
const crashed = await ask(first, '2026-12-20')
await claim()
await silent(crashed)
assert.equal((await claim()).attempts, 2)
assert.equal(await used('2026-12-20'), 1)
await silent(crashed)
assert.equal(await claim(), undefined)
assert.equal(await used('2026-12-20'), 0)

// A job from before this migration has no day, and other conversations don't wait for each other.
const old = await ask(first, null)
await ask(await session(), '1970-01-01')
await claim()
await end(old, 'failed')
assert.equal(await used('1970-01-01'), 4)
console.log('chat queue SQL: ok')
