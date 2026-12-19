import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_NOT_FOLLOW_TEXT, EMPTY_RULE, type AutoDmRule, type OutgoingDm, type PersonRun, type RunStep } from './auto-dm-rules'
import { claimRun, type AnswerClaim, type AnswerResult, type RunClaim } from './auto-dm'
import { runAutoDm } from './auto-dm-runner'
import { fetchFollowsBusiness, InstagramApiError, sendAutoDm } from './instagram'

/**
 * Whole Auto DM conversations, as a customer sees them. The runs live in memory by default, in a copy of what the
 * migration's functions do. AUTO_DM_TEST_DB=<url of an empty, throwaway Postgres> runs the same conversations
 * against the real SQL.
 */
const TEST_DB = process.env.AUTO_DM_TEST_DB

interface StoredRun extends PersonRun {
  id: string
  ruleId: string
  trigger: string
  person: string | null
  igsid: string | null
  error: string | null
  mids: string[]
  answering: boolean
  through: number
  pending: number
}

const { state } = vi.hoisted(() => ({
  state: { rules: [] as unknown[], runs: [] as unknown[], sentMids: new Set<string>() },
}))
const runs = state.runs as StoredRun[]

const HOUR_MS = 60 * 60 * 1000
const newRun = (ruleId: string, trigger: string, person: string | null): StoredRun => {
  const now = new Date()
  return {
    id: randomUUID(), ruleId, trigger, person, igsid: null, step: 'started', error: null, buttons: [], mids: [],
    createdAt: now, updatedAt: now, answering: false, through: 0, pending: 0,
  }
}

const memory = {
  async claimRun(_user: string, ruleId: string, claim: RunClaim) {
    const isLocked = runs.some((run) => {
      const age = Date.now() - run.createdAt.getTime()
      const isStuck = run.step === 'started' && age > 5 * 60 * 1000
      return run.ruleId === ruleId && run.person === claim.personId && age < 24 * HOUR_MS && run.step !== 'failed' && !isStuck
    })
    if (isLocked || runs.some((run) => run.trigger === claim.triggerId)) return null
    const run = newRun(ruleId, claim.triggerId, claim.personId)
    runs.push(run)
    return run.id
  },
  async claimAnswer(_user: string, ruleId: string, claim: AnswerClaim) {
    const isTap = claim.kind === 'tap'
    const run = runs.findLast(
      (candidate) =>
        candidate.ruleId === ruleId &&
        [candidate.igsid, candidate.person].includes(claim.igsid) &&
        (isTap || Date.now() - candidate.createdAt.getTime() < 24 * HOUR_MS),
    )
    if (!run) {
      const started = newRun(ruleId, claim.mid, claim.igsid)
      Object.assign(started, { igsid: claim.igsid, answering: true, through: claim.sentAt.getTime() })
      runs.push(started)
      return { id: started.id, step: started.step }
    }
    const sentAt = claim.sentAt.getTime()
    if (sentAt <= run.through) return null
    if (run.answering) {
      if (isTap) run.pending = Math.max(run.pending, sentAt)
      return null
    }
    Object.assign(run, { answering: true, pending: 0, through: sentAt, igsid: claim.igsid })
    return { id: run.id, step: run.step }
  },
  async finishAnswer(_user: string, id: string, result: AnswerResult) {
    const run = runs.find((candidate) => candidate.id === id)
    if (!run) return false
    const answering = run.pending > result.through.getTime()
    Object.assign(run, {
      step: result.step, error: result.error, updatedAt: new Date(), answering, pending: 0, igsid: result.igsid ?? run.igsid,
      through: Math.max(run.through, result.through.getTime(), run.pending),
      buttons: [...new Set([...run.buttons, ...(result.sent?.buttons ?? [])])],
    })
    return answering
  },
  async listPersonRuns(_user: string, igsid: string) {
    return new Map(runs.filter((run) => [run.igsid, run.person].includes(igsid)).map((run) => [run.ruleId, { ...run }]))
  },
}

const exec = promisify(execFile)
const sql = async (text: string): Promise<string> => {
  const { stdout } = await exec('psql', [TEST_DB ?? '', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', text])
  return stdout.trim()
}
const literal = (value: unknown): string => {
  if (value === null) return 'null'
  if (value instanceof Date) return `'${value.toISOString()}'::timestamptz`
  if (Array.isArray(value)) return `array[${value.map(literal).join(',')}]::text[]`
  return typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value)
}
const call = (name: string, ...args: unknown[]) => sql(`select to_json(r) from public.${name}(${args.map(literal).join(',')}) r`)

const postgres = {
  async claimRun(user: string, ruleId: string, { source, triggerId, personId, username, text }: RunClaim) {
    const row = await call('claim_auto_dm_run', user, ruleId, source, triggerId, personId, username, text, 24)
    return row ? (JSON.parse(row) as string | null) : null
  },
  async claimAnswer(user: string, ruleId: string, claim: AnswerClaim) {
    const { kind, mid, igsid, username, text, sentAt } = claim
    const row = await call('claim_auto_dm_answer', user, ruleId, kind === 'tap', mid, igsid, username, text, sentAt, 24, 90)
    if (!row) return null
    const { run_id: id, run_step: step } = JSON.parse(row) as { run_id: string; run_step: RunStep }
    return { id, step }
  },
  async finishAnswer(user: string, id: string, { step, error, igsid, through, sent }: AnswerResult) {
    const row = await call('finish_auto_dm_answer', user, id, step, error, igsid ?? null, through, sent?.mid ?? null, sent?.buttons ?? [], 90)
    return JSON.parse(row) as boolean
  },
  async listPersonRuns(user: string, igsid: string) {
    const rows = await sql(`select coalesce(json_agg(r order by created_at), '[]') from public.auto_dm_runs r
      where user_id = ${literal(user)} and (igsid = ${literal(igsid)} or person_id = ${literal(igsid)})`)
    return new Map(
      (JSON.parse(rows) as { rule_id: string; step: RunStep; buttons: string[]; created_at: string; updated_at: string; error: string }[]).map(
        (row) => [row.rule_id, { ...row, createdAt: new Date(row.created_at), updatedAt: new Date(row.updated_at) }],
      ),
    )
  },
}

vi.mock('./inbox-rules', async (importOriginal) => ({ ...(await importOriginal<typeof import('./inbox-rules')>()), DM_APPROVED: true }))
vi.mock('./auto-dm', () => {
  const store = () => (TEST_DB ? postgres : memory)
  return {
    claimRun: (...args: Parameters<typeof memory.claimRun>) => store().claimRun(...args),
    listRules: async () => state.rules,
    claimAnswer: (...args: Parameters<typeof memory.claimAnswer>) => store().claimAnswer(...args),
    finishAnswer: (...args: Parameters<typeof memory.finishAnswer>) => store().finishAnswer(...args),
    listPersonRuns: (...args: Parameters<typeof memory.listPersonRuns>) => store().listPersonRuns(...args),
  }
})
vi.mock('./comments', () => ({ recordOwnReply: vi.fn() }))
vi.mock('./connection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./connection')>()),
  getPublishingAccount: async () => ({ accessToken: 'token', instagramUserId: '1784', username: 'kopisenja' }),
  markNeedsReconnect: async () => {},
}))
vi.mock('./dm', () => ({ getConversation: async () => null, recordMessage: async () => true, recordPrivateReply: vi.fn() }))
vi.mock('./instagram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./instagram')>()),
  fetchFollowsBusiness: vi.fn(),
  sendAutoDm: vi.fn(),
}))

const USER = '00000000-0000-4000-8000-0000000000aa'
const OPENER = 'Mau linknya?'
const FOLLOW = 'Follow dulu baru dapet'
const MAIN = 'Ini linknya'
const NOT_FOLLOWING = DEFAULT_NOT_FOLLOW_TEXT.replace('{akun}', 'kopisenja')
const UNREADABLE = 'Sebentar ya, status follow kamu belum kebaca. Coba tekan tombolnya sekali lagi 🙏'

let rule: AutoDmRule
let customer: string
let sent: OutgoingDm[]

const ebook = (overrides: Partial<AutoDmRule> = {}): AutoDmRule => ({
  ...EMPTY_RULE, id: randomUUID(), isActive: true, createdAt: new Date(), name: 'ebook', keywords: ['MAU'], dmTrigger: true,
  opener: false, openerText: OPENER, openerButton: 'Kirim linknya', followGate: true, followText: FOLLOW, followButton: 'sudah follow',
  mainText: MAIN, ...overrides,
})

/** The rule of this test, in the database too: runs refer to it. */
async function given(overrides: Partial<AutoDmRule> = {}) {
  rule = ebook(overrides)
  state.rules = [rule]
  if (!TEST_DB) return
  await sql(`insert into public.auto_dm_rules (id, user_id, account_id, name, main_text) values ('${rule.id}', '${USER}', '1784', 'ebook', 'x')`)
}

let start: number
/** This many seconds into the test. The clock follows the messages: each arrives a second after it was sent. */
const at = (seconds: number) => new Date(start + seconds * 1000)
const arrive = (sentAt: Date) => vi.setSystemTime(Math.max(Date.now(), sentAt.getTime() + 1000))
/** The customer writes, or taps as the worker sees it: a message with the button's title. */
const write = (text: string, sentAt = at(0), mid: string = randomUUID(), ownerAnswered = false) => {
  arrive(sentAt)
  return runAutoDm(USER, '1784', [{ kind: 'dm', message: { mid, igsid: customer, fromCustomer: true, text, sentAt }, ownerAnswered }])
}
/** The same tap, as the webhook brings it. */
const tapButton = (title: string, sentAt = at(0), mid: string = randomUUID()) => {
  arrive(sentAt)
  return runAutoDm(USER, '1784', [{ kind: 'postback', postback: { mid, igsid: customer, title, payload: `autodm:${rule.id}`, sentAt } }])
}
/** The customer comments. */
const comment = (text: string, id: string = randomUUID()) =>
  runAutoDm(USER, '1784', [
    {
      kind: 'comment',
      comment: { id, mediaId: '111', parentId: null, fromId: customer, username: 'rani', text, createdAt: new Date(), isHidden: false, isFromOwner: false },
    },
  ])
/** The last run began this much longer ago. */
async function age(minutes: number) {
  if (TEST_DB) await sql(`update public.auto_dm_runs set created_at = created_at - interval '${minutes} minutes' where rule_id = '${rule.id}'`)
  else for (const run of runs) run.createdAt = new Date(run.createdAt.getTime() - minutes * 60 * 1000)
}
const texts = () => sent.map((dm) => dm.text)
const run = async () => (await (TEST_DB ? postgres : memory).listPersonRuns(USER, customer)).get(rule.id) as unknown as StoredRun
const follows = (...answers: (boolean | Error)[]) => {
  for (const answer of answers) {
    if (answer instanceof Error) vi.mocked(fetchFollowsBusiness).mockRejectedValueOnce(answer)
    else vi.mocked(fetchFollowsBusiness).mockResolvedValueOnce(answer)
  }
}
const refused = () => new InstagramApiError('Instagram tidak memberi status follow', null, 200)

beforeAll(async () => {
  if (!TEST_DB) return
  await sql(`
    drop schema public cascade; create schema public; create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key);
    insert into auth.users values ('${USER}') on conflict do nothing;
    do $$ begin create role anon; create role authenticated; create role service_role; exception when duplicate_object then null; end $$;
    create table public.instagram_connections (webhooks_subscribed_at timestamptz, webhooks_attempted_at timestamptz);
    create function public.stamp_account() returns trigger language plpgsql as $$ begin return new; end $$;`)
  for (const name of ['20261019130000_auto_dm', '20261219030000_auto_dm_alur']) {
    await sql(readFileSync(`supabase/migrations/${name}.sql`, 'utf8'))
  }
})

beforeEach(async () => {
  vi.resetAllMocks()
  start = performance.timeOrigin + performance.now()
  vi.useFakeTimers({ toFake: ['Date'], now: start - 120_000 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  runs.length = 0
  sent = []
  customer = String(Math.floor(Math.random() * 1e15))
  vi.mocked(sendAutoDm).mockImplementation(async (_token, _account, _to, dm) => {
    sent.push(dm)
    return { messageId: randomUUID(), recipientId: customer }
  })
  await given()
})

afterAll(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('kata kunci lewat DM', () => {
  it('sudah follow: langsung pesan utama, tanpa diminta follow', async () => {
    follows(true)
    await write('MAU')
    expect(texts()).toEqual([MAIN])
    expect((await run()).step).toBe('main_sent')
  })

  it('belum follow: diminta follow, dengan tombol profil dan tombol sudah follow', async () => {
    follows(false)
    await write('MAU')
    expect(sent).toEqual([
      {
        text: FOLLOW,
        buttons: [
          { type: 'web_url', title: 'Buka profil', url: 'https://www.instagram.com/kopisenja/' },
          { type: 'postback', title: 'sudah follow', payload: `autodm:${rule.id}` },
        ],
      },
    ])
  })

  it('DM pembuka tetap jalan bila aktif, dan ceknya baru sesudah tombolnya ditekan', async () => {
    await given({ opener: true })
    await write('MAU')
    expect(texts()).toEqual([OPENER])
    expect(fetchFollowsBusiness).not.toHaveBeenCalled()

    follows(false)
    await write('Kirim linknya', at(5))
    expect(texts()).toEqual([OPENER, FOLLOW])
  })

  it('diketik ulang sebelum selesai: lanjut dari langkahnya, cek follow dulu', async () => {
    follows(false, false, true)
    await write('MAU')
    await write('MAU', at(5))
    await write('mau dong', at(10))
    expect(texts()).toEqual([FOLLOW, FOLLOW, MAIN])
  })

  it('diketik ulang saat DM pembuka belum ditekan: DM pembuka lagi', async () => {
    await given({ opener: true })
    await write('MAU')
    await write('MAU', at(5))
    expect(texts()).toEqual([OPENER, OPENER])
  })

  it('diketik ulang sesudah selesai: pesan utama lagi, tetapi obrolan biasa dibiarkan untuk owner', async () => {
    follows(true)
    await write('MAU')
    await write('mau dong kak 🙏', at(5))
    await write('mau tanya ongkir ke Bandung', at(10))
    expect(texts()).toEqual([MAIN, MAIN])
  })

  it('aturan "kata apa pun" tidak membalas setiap pesan', async () => {
    await given({ matchAny: true, followGate: false })
    await write('halo')
    await write('harganya berapa?', at(5))
    expect(texts()).toEqual([MAIN])
  })

  it('tidak menimpali owner yang sudah membalas sendiri', async () => {
    await write('MAU', at(0), randomUUID(), true)
    expect(sent).toEqual([])
  })
})

describe('menunggu follow', () => {
  beforeEach(async () => {
    follows(false)
    await write('MAU', at(-60))
    sent = []
  })

  it.each([
    ['worker', write],
    ['webhook', tapButton],
  ])('tombol ditekan 3x tanpa follow selalu dijawab "belum follow", lalu sesudah follow pesan utama (%s)', async (_path, tap) => {
    follows(false, false, false, true)
    for (const seconds of [5, 10, 15, 20]) await tap('sudah follow', at(seconds))
    expect(texts()).toEqual([NOT_FOLLOWING, NOT_FOLLOWING, NOT_FOLLOWING, MAIN])
    expect(sent[0].buttons.map((button) => button.title)).toEqual(['Buka profil', 'sudah follow'])
  })

  it('memakai teks "belum follow" milik owner', async () => {
    Object.assign(rule, { notFollowText: 'Eits, follow @{akun} dulu!' })
    follows(false)
    await write('sudah follow')
    expect(texts()).toEqual(['Eits, follow @kopisenja dulu!'])
  })

  it.each(['sudah', 'udah', 'Sudah follow', 'udah follow kak', 'done', 'Sudah! 🙌'])('"%s" yang diketik dianggap menekan tombol', async (typed) => {
    follows(false)
    await write(typed)
    expect(texts()).toEqual([NOT_FOLLOWING])
  })

  it.each(['belum', 'sudah transfer ya kak', 'sudah berapa lama jualannya?'])('"%s" tidak dianggap menekan tombol', async (typed) => {
    await write(typed)
    expect(sent).toEqual([])
  })

  it('cek follow gagal sekali: dicoba lagi dan dijawab seperti biasa', async () => {
    follows(refused(), true)
    await write('sudah follow')
    expect(texts()).toEqual([MAIN])
  })

  it('cek follow gagal dua kali: pesan netral, owner melihat sebabnya, dan ketukan berikutnya tetap jalan', async () => {
    follows(refused(), refused())
    await write('sudah follow')
    expect(texts()).toEqual([UNREADABLE])
    expect(await run()).toMatchObject({
      step: 'follow_requested',
      error: 'Status follow tidak terbaca. Instagram menolak: Instagram tidak memberi status follow',
    })

    follows(true)
    await write('sudah follow', at(5))
    expect(texts()).toEqual([UNREADABLE, MAIN])
    expect((await run()).error).toBeNull()
  })

  it('DM gagal terkirim: owner melihat sebabnya, dan ketukan berikutnya mencoba lagi', async () => {
    follows(true, true)
    vi.mocked(sendAutoDm).mockRejectedValueOnce(new InstagramApiError('Sedang sibuk', 2, 500))
    await write('sudah follow')
    expect(await run()).toMatchObject({ step: 'failed', error: 'Instagram menolak: Sedang sibuk' })

    await write('sudah follow', at(5))
    expect(texts()).toEqual([MAIN])
  })

  it.each([
    ['ditarik worker sekaligus', async (taps: (() => Promise<void>)[]) => { arrive(at(4)); for (const tap of taps) await tap() }],
    ['datang satu per satu lewat webhook', async (taps: (() => Promise<void>)[]) => { for (const tap of taps) await tap() }],
    ['datang bersamaan', async (taps: (() => Promise<void>)[]) => { await Promise.all(taps.map((tap) => tap())) }],
  ])('4 ketukan beruntun yang %s: satu balasan', async (_how, deliver) => {
    vi.mocked(fetchFollowsBusiness).mockResolvedValue(false)
    await deliver([0, 0, 1, 2].map((seconds) => {
      const sentAt = at(seconds)
      return () => write('sudah follow', sentAt)
    }))
    expect(texts()).toEqual([NOT_FOLLOWING])
  })

  it('ketukan yang masuk saat balasan sebelumnya masih diproses tetap dijawab, dengan cek follow baru', async () => {
    let answerFirstCheck: (follows: boolean) => void = () => {}
    vi.mocked(fetchFollowsBusiness)
      .mockImplementationOnce(() => new Promise((resolve) => { answerFirstCheck = resolve }))
      .mockResolvedValueOnce(true)
    const first = write('sudah follow')
    await vi.waitFor(() => expect(fetchFollowsBusiness).toHaveBeenCalledTimes(2))
    // Seen by another poll, sent after the person followed.
    await write('sudah follow', at(30))
    expect(sent).toEqual([])
    answerFirstCheck(false)
    await first
    expect(texts()).toEqual([NOT_FOLLOWING, MAIN])
  })

  it('ketukan dijawab walau owner menulis sesudahnya', async () => {
    follows(false)
    await write('sudah follow', at(0), randomUUID(), true)
    expect(texts()).toEqual([NOT_FOLLOWING])
  })
})

it('webhook dan worker menerima pesan yang sama: satu balasan', async () => {
  vi.mocked(fetchFollowsBusiness).mockResolvedValue(false)
  const keyword = at(0)
  await Promise.all([write('MAU', keyword, 'sama'), write('MAU', keyword, 'sama')])
  expect(texts()).toEqual([FOLLOW])

  const tapped = at(5)
  await Promise.all([tapButton('sudah follow', tapped, 'ketuk'), write('sudah follow', tapped, 'ketuk')])
  expect(texts()).toEqual([FOLLOW, NOT_FOLLOWING])
})

describe('tombol lama', () => {
  it.each([
    ['worker', write],
    ['webhook', tapButton],
  ])('sesudah selesai mengirim pesan utama lagi (%s)', async (_path, tap) => {
    follows(false, true)
    await write('MAU')
    await tap('sudah follow', at(5))
    await tap('sudah follow', at(10))
    expect(texts()).toEqual([FOLLOW, MAIN, MAIN])
  })

  it('tetap dikenali sesudah owner mengganti teks tombolnya', async () => {
    follows(false, false)
    await write('MAU')
    Object.assign(rule, { followButton: 'Aku udah follow' })
    await write('sudah follow', at(5))
    expect(texts()).toEqual([FOLLOW, NOT_FOLLOWING])
  })

  it('dijawab juga bila alurnya tidak tercatat', async () => {
    follows(false)
    await tapButton('sudah follow')
    expect(texts()).toEqual([FOLLOW])
  })
})

describe('"Juga balas kalau ada yang DM kata kuncinya" mati', () => {
  beforeEach(() => given({ dmTrigger: false }))

  it('yang alurnya belum selesai tetap dijawab saat mengetik kata kuncinya, sesudah selesai tidak lagi', async () => {
    follows(false, false, true, true)
    await comment('MAU')
    await write('MAU', at(5))
    await write('MAU', at(10))
    expect(texts()).toEqual([FOLLOW, FOLLOW, MAIN])
    await write('MAU', at(15))
    expect(texts()).toHaveLength(3)
    await write('sudah follow', at(20))
    expect(texts().slice(3)).toEqual([MAIN])
  })

  it('tanpa alur, atau alurnya sudah lewat 24 jam, kata kuncinya tidak dijawab; tombolnya tetap', async () => {
    await write('MAU')
    expect(sent).toEqual([])
    follows(false, false)
    await comment('MAU')
    await age(25 * 60)
    await write('MAU', at(5))
    expect(texts()).toEqual([FOLLOW])
    await write('sudah follow', at(10))
    expect(texts()).toEqual([FOLLOW, NOT_FOLLOWING])
  })
})

describe('komentar', () => {
  beforeEach(() => given({ dmTrigger: false, followGate: false }))

  it('yang sudah dapat DM tidak dapat lagi dalam 24 jam', async () => {
    await comment('MAU')
    await comment('MAU')
    expect(texts()).toEqual([MAIN])
  })

  it('DM pertama gagal: komentar yang sama tidak diulang, komentar berikutnya dijawab', async () => {
    vi.mocked(sendAutoDm).mockRejectedValueOnce(new InstagramApiError('Instagram tidak menjawab', null, 0))
    await comment('MAU', 'pertama')
    await comment('MAU', 'pertama')
    expect(sent).toEqual([])
    expect(await run()).toMatchObject({ step: 'failed', error: 'Instagram menolak: Instagram tidak menjawab' })
    await comment('MAU', 'kedua')
    expect(texts()).toEqual([MAIN])
  })

  it('DM pertama gagal: kata kunci lewat DM juga dijawab', async () => {
    vi.mocked(sendAutoDm).mockRejectedValueOnce(new InstagramApiError('Instagram tidak menjawab', null, 0))
    await comment('MAU')
    await write('MAU', at(5))
    expect(texts()).toEqual([MAIN])
  })

  it('yang macet di tengah jalan hanya menahan komentar berikutnya 5 menit', async () => {
    await claimRun(USER, rule.id, { source: 'comment', triggerId: 'macet', personId: customer, username: 'rani', text: 'MAU' })
    await comment('MAU', 'kedua')
    expect(sent).toEqual([])
    await age(6)
    await comment('MAU', 'macet')
    expect(sent).toEqual([])
    await comment('MAU', 'ketiga')
    expect(texts()).toEqual([MAIN])
  })
})
