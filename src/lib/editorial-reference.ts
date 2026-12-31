import 'server-only'
import { AiOutputError, readJson, runLogged, snippetOf } from './ai'
import { ApifyError, fetchProfileCaptions, findCompetitors, getCachedCompetitors, saveCachedCompetitors, type Competitor, type CompetitorSearch } from './apify'
import { getBrandFields } from './brand'
import { getConnectedAccountId, getConnection } from './connection'
import {
  canRequest,
  EDITORIAL_STATUSES,
  editorialGuide,
  MAX_EXAMPLES,
  parseUsername,
  pickExamples,
  pickPosts,
  readChoice,
  readExamples,
  REQUEST_COOLDOWN_MS,
  type EditorialCandidate,
  type EditorialExample,
  type EditorialReference,
  type EditorialStatus,
} from './editorial-options'
import { describeError } from './errors'
import { chatCompletion, type ChatMessage } from './nine-router'
import { db, unwrap } from './supabase'

/**
 * Brand › Akun acuan tulisan, the worker's side: find one public account in the brand's niche (or take the one the
 * owner named), scrape its profile once with Apify, read the captions of its best recent posts in one AI call and
 * keep their editorial patterns (content ideas, hooks, order, CTA). No slide image is read: that took minutes. The writer side (editorialForPrompt) only reads what is stored.
 */

interface Row {
  user_id: string
  account_id: string
  status: string
  requested_username: string
  username: string
  followers: number | null
  reason: string
  candidates: unknown
  examples: unknown
  error: string | null
  attempts: number
  requested_at: string | null
  fetched_at: string | null
}

/**
 * One Apify search. Looking accounts up by name took at most 59 s (p90 under 25 s). A keyword search either answers
 * within 90 s (62 of 131 runs, Dec 2026) or drags on for up to 17 minutes; waiting 280 s found only 14 more and failed the rest.
 */
const SEARCH_TIMEOUT_MS = 90_000
/** Accounts worth choosing from. With fewer, the slow keyword search adds some. */
const ENOUGH_ACCOUNTS = 3

const COLUMNS = 'user_id, account_id, status, requested_username, username, followers, reason, candidates, examples, error, attempts, requested_at, fetched_at'
const table = () => db().from('editorial_references')
const now = () => new Date().toISOString()

function toReference(row: Row): EditorialReference {
  return {
    status: (EDITORIAL_STATUSES as readonly string[]).includes(row.status) ? (row.status as EditorialStatus) : 'failed',
    requestedUsername: row.requested_username,
    username: row.username,
    followers: row.followers,
    reason: row.reason,
    candidates: Array.isArray(row.candidates) ? (row.candidates as EditorialCandidate[]) : [],
    examples: Array.isArray(row.examples) ? (row.examples as EditorialExample[]) : [],
    error: row.error,
    fetchedAt: row.fetched_at ? new Date(row.fetched_at) : null,
    requestedAt: row.requested_at ? new Date(row.requested_at) : null,
  }
}

export async function getEditorialReference(userId: string, accountId: string): Promise<EditorialReference | null> {
  const row = unwrap(await table().select(COLUMNS).eq('user_id', userId).eq('account_id', accountId).maybeSingle()) as Row | null
  return row ? toReference(row) : null
}

/** Queues the brand's first search, once: a brand that already has a row keeps it. */
export async function ensureEditorialReference(userId: string, accountId: string): Promise<void> {
  unwrap(await table().upsert({ user_id: userId, account_id: accountId }, { onConflict: 'user_id,account_id', ignoreDuplicates: true }))
}

/**
 * Queues a failed search again, a day after it failed. Asked when the brand writes, so a brand nobody uses costs no
 * scrape; the database decides, so requests side by side queue it once.
 */
async function retryFailedReference(userId: string, accountId: string): Promise<void> {
  unwrap(await table()
    .update({ status: 'pending', attempts: 0, error: null, updated_at: now() })
    .eq('user_id', userId)
    .eq('account_id', accountId)
    .eq('status', 'failed')
    .lt('updated_at', new Date(Date.now() - REQUEST_COOLDOWN_MS).toISOString()))
}

export class EditorialRequestError extends Error {
  override name = 'EditorialRequestError'
}

/**
 * The owner's "Ganti akun acuan" (a username) or "Perbarui acuan" ('' searches again, the current account when it
 * has one). At most once a day, never while a run is going: each one scrapes Instagram.
 */
export async function requestEditorialReference(userId: string, accountId: string, username: string | null): Promise<void> {
  const current = await getEditorialReference(userId, accountId)
  if (!canRequest(current, new Date())) {
    throw new EditorialRequestError(current?.status === 'pending' || current?.status === 'running'
      ? 'Akun acuan sedang dicari. Tunggu sampai selesai.'
      : 'Akun acuan baru bisa diganti atau diperbarui sekali sehari.')
  }
  unwrap(await table().upsert({
    user_id: userId,
    account_id: accountId,
    status: 'pending',
    requested_username: username ?? current?.username ?? '',
    attempts: 0,
    error: null,
    requested_at: now(),
    updated_at: now(),
  }, { onConflict: 'user_id,account_id' }))
}

/**
 * The patterns for one writer request, '' when the brand has none yet. A brand without a row is queued here, so a
 * brand analysed before this feature gets its reference the first time it writes, and so is one whose search failed;
 * the request does not wait for it.
 */
export async function editorialForPrompt(userId: string, accountId: string | undefined, query: string): Promise<{ guide: string; used: number }> {
  if (!accountId) return { guide: '', used: 0 }
  try {
    const reference = await getEditorialReference(userId, accountId)
    if (!reference) {
      await ensureEditorialReference(userId, accountId)
      return { guide: '', used: 0 }
    }
    if (reference.status === 'failed') await retryFailedReference(userId, accountId)
    if (reference.status !== 'ready' || reference.examples.length === 0) return { guide: '', used: 0 }
    const examples = pickExamples(reference.examples, query)
    return { guide: editorialGuide(reference.username, examples), used: examples.length }
  } catch (error) {
    console.warn('[acuan tulisan] tidak terbaca, lanjut tanpa:', describeError(error))
    return { guide: '', used: 0 }
  }
}

export async function claimEditorialReference(): Promise<Row | null> {
  const rows = unwrap(await db().rpc('claim_editorial_reference')) as Row[] | null
  return rows?.[0] ?? null
}

/**
 * The AI's answer as JSON. Some come back broken (3 of 12 in a check, Dec 2026), so it is asked for once more;
 * after that the run fails and is tried again, instead of ending as an account without anything to learn from.
 */
async function askJson(messages: ChatMessage[]): Promise<Record<string, unknown>> {
  let answer = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    answer = await chatCompletion(messages, undefined, undefined, undefined, 'low')
    const json = readJson(answer)
    if (json) return json
  }
  throw new AiOutputError(snippetOf(answer))
}

/**
 * Where to look: accounts the AI knows in the brand's niche (checked against Instagram, so an invented one drops
 * out) and keywords for Instagram's account search, which matches names only and finds small accounts.
 */
async function searchPlan(brand: string): Promise<{ accounts: string[]; keywords: string[] }> {
  const json = await askJson([
    { role: 'system', content: 'Kamu membantu mencari akun Instagram sejenis untuk dipelajari ide konten dan cara menulis caption-nya. Jawab JSON saja.' },
    { role: 'user', content: [
      'Brand:', brand, '',
      'Cari akun Instagram sejenis yang aktif dan menulis caption yang bagus (bukan hanya emoji/hashtag) untuk audiens yang mirip, sebaiknya di negara dan bahasa yang sama, dengan skala yang masuk akal (bukan selalu yang terbesar).',
      '1. "accounts": sampai 6 username yang benar-benar kamu ketahui ada (tanpa @). Jangan mengarang; kosongkan kalau tidak yakin.',
      '2. "keywords": 2 kata kunci pencarian akun (1–3 kata, tanpa nama brand ini).',
      'Format: {"accounts": ["…"], "keywords": ["…", "…"]}',
    ].join('\n') },
  ])
  const list = (value: unknown, max: number) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') .slice(0, max) : []
  return {
    accounts: list(json.accounts, 6).map(parseUsername).filter((name): name is string => name !== null),
    keywords: list(json.keywords, 2).map((word) => word.trim().slice(0, 60)).filter((word) => word.length > 1),
  }
}

async function searchAccounts(search: CompetitorSearch, max: number): Promise<Competitor[]> {
  const cached = await getCachedCompetitors(search, max).catch(() => null)
  if (cached) return cached
  const found = await findCompetitors(search, max, undefined, SEARCH_TIMEOUT_MS)
  await saveCachedCompetitors(search, max, found).catch(() => undefined)
  return found
}

const summaryOf = (account: Competitor) => {
  const posts = account.recentPosts
  const likes = posts.map((post) => post.likes).filter((value): value is number => value !== null)
  return {
    username: account.username,
    name: account.name,
    bio: account.bio,
    followers: account.followers,
    posts: account.postsCount,
    medianLikes: likes.length ? likes.sort((a, b) => a - b)[Math.floor(likes.length / 2)] : null,
    captions: posts.slice(0, 3).map((post) => post.caption.slice(0, 160)),
  }
}

/** The AI's pick among the accounts found, judged on fit and caption quality before size; null when none fits. */
async function chooseAccount(brand: string, accounts: Competitor[]) {
  const json = await askJson([
    { role: 'system', content: 'Kamu memilih satu akun Instagram yang ide konten dan caption-nya layak dipelajari sebuah brand. Jawab JSON saja.' },
    { role: 'user', content: [
      'Brand:', brand, '',
      'Kandidat (data publik):', JSON.stringify(accounts.map(summaryOf)), '',
      'Yang dipelajari hanya IDE KONTEN dan CARA MENULIS caption (hook, urutan isi, CTA), bukan bisnisnya. Pilih SATU akun dengan pertimbangan berurutan: (1) topik dan audiens paling mirip; (2) caption-nya benar-benar ditulis (bercerita, menjelaskan, atau mengajak), bukan hanya emoji atau hashtag; (3) interaksi konsisten di beberapa post, bukan satu yang viral; (4) jumlah follower hanya sinyal tambahan.',
      'Skala hanya jadi masalah kalau model bisnisnya beda jauh dan akan menyesatkan cara bicara (mis. agen properti lokal meniru developer nasional). Kreator atau media edukatif besar dengan topik dan audiens yang sama tetap boleh dipilih.',
      'Kalau tidak ada yang cukup cocok, isi "username" dengan null. Jangan memaksakan akun yang salah.',
      'Format: {"username": "…" | null, "reason": "1–2 kalimat", "candidates": [{"username": "…", "fit": true|false, "reason": "singkat"}]}',
    ].join('\n') },
  ])
  return readChoice(json, accounts.map((account) => ({ username: account.username, followers: account.followers })))
}

const READ_TASK = [
  'Ini caption post Instagram dari akun lain, bernomor, dengan jumlah suka dan komentar publiknya.',
  `Pilih sampai ${MAX_EXAMPLES} caption yang paling layak dipelajari (ide kontennya menarik dan tulisannya jelas), utamakan yang interaksinya tinggi, dan jelaskan POLA-nya supaya brand lain bisa belajar ide konten dan cara menyampaikan, bukan isinya.`,
  'Tulis dalam bahasa Indonesia, umum dan bisa dipakai brand lain: jangan menyebut nama akun, merek, produk, harga, angka, promo, atau klaim dari caption itu.',
  'Lewati caption yang isinya hanya pengumuman singkat, ucapan, atau daftar hashtag.',
  'Format JSON: {"examples": [{"post": nomor caption, "angle": "ide kontennya: topik dan sudut bahasannya", "hook": "bentuk kalimat pembuka, mis. pertanyaan + masalah pembaca", "structure": ["fungsi bagian 1", "fungsi bagian 2", …], "benefit": "manfaat untuk pembaca", "cta": "cara mengajak bertindak", "pattern": "satu pola yang paling layak diadaptasi, termasuk cara hook dibayar"}]}',
].join('\n')

/** The patterns of the best captions, in one text-only AI call. */
async function readCaptions(posts: ReturnType<typeof pickPosts>) {
  const list = posts.map((post, index) => [
    `#${index + 1} (${post.likes ?? '?'} suka, ${post.comments ?? '?'} komentar)`,
    post.caption.slice(0, 1200),
  ].join('\n')).join('\n\n')
  return readExamples(await askJson([{ role: 'user', content: `${READ_TASK}\n\n${list}` }]), posts)
}

function describeBrand(fields: Awaited<ReturnType<typeof getBrandFields>>, ownUsername: string | null): string {
  return [
    fields?.name && `Nama: ${fields.name}`,
    fields?.category && `Kategori: ${fields.category}`,
    fields?.description && `Deskripsi: ${fields.description}`,
    fields?.audience && `Target audiens: ${fields.audience}`,
    ownUsername && `Akun Instagram sendiri (jangan dipilih): @${ownUsername}`,
  ].filter(Boolean).join('\n')
}

/** One run for one brand. Never throws: the outcome, a failure included, is stored on the row. */
export async function processEditorialReference(row: Row): Promise<void> {
  const { user_id: userId, account_id: accountId } = row
  const save = async (fields: Record<string, unknown>) => {
    unwrap(await table().update({ ...fields, updated_at: now() }).eq('user_id', userId).eq('account_id', accountId))
  }
  try {
    const result = await runLogged(userId, 'editorial_reference', { requested: row.requested_username || null }, async () => {
      const [fields, connection, connected] = await Promise.all([getBrandFields(userId, accountId), getConnection(userId), getConnectedAccountId(userId)])
      const ownUsername = connected === accountId && connection && !connection.provisional ? connection.username : null
      const brand = describeBrand(fields, ownUsername)
      let username = parseUsername(row.requested_username)
      let reason = username ? 'Dipilih owner.' : ''
      let candidates: EditorialCandidate[] = []
      if (!username) {
        const found = new Map<string, Competitor>()
        const plan = await searchPlan(brand)
        const keep = (accounts: Competitor[]) => {
          for (const account of accounts) if (account.username !== ownUsername) found.set(account.username, account)
        }
        const searches: CompetitorSearch[] = [
          ...(plan.accounts.length > 0 ? [{ kind: 'username' as const, usernames: plan.accounts }] : []),
          ...plan.keywords.map((keyword) => ({ kind: 'keyword' as const, keyword })),
        ]
        let failure: ApifyError | null = null
        for (const search of searches) {
          if (found.size >= ENOUGH_ACCOUNTS) break
          try {
            keep(await searchAccounts(search, 5))
          } catch (error) {
            // One slow or refused search doesn't cost the brand the accounts the others find.
            if (!(error instanceof ApifyError)) throw error
            failure = error
            console.warn(`[acuan tulisan] pencarian ${search.kind} dilewati:`, describeError(error))
          }
        }
        if (found.size === 0 && failure) throw failure
        if (found.size === 0) return { status: 'none' as const, reason: 'Tidak menemukan akun sejenis di Instagram.', candidates: [] }
        const choice = await chooseAccount(brand, [...found.values()])
        candidates = choice.candidates
        if (!choice.username) return { status: 'none' as const, reason: choice.reason || 'Tidak ada akun yang cukup cocok.', candidates }
        username = choice.username
        reason = choice.reason
      }
      // One details run gives the followers and the captions: no second scrape, no slide image.
      const profile = await fetchProfileCaptions(username)
      if (!profile) return { status: 'none' as const, username, reason: `@${username} tidak ditemukan atau akunnya privat.`, candidates }
      const followers = profile.followers
      const picked = pickPosts(profile.posts)
      const examples = picked.length > 0 ? await readCaptions(picked) : []
      if (examples.length === 0) {
        return { status: 'none' as const, username, followers, reason: `Caption @${username} terlalu singkat untuk dipelajari. Coba akun lain.`, candidates }
      }
      return { status: 'ready' as const, username, followers, reason, candidates, examples }
    }, { unmetered: true, logOutput: (value) => ({ status: value.status, username: 'username' in value ? value.username : null, examples: 'examples' in value ? value.examples?.length ?? 0 : 0 }) })
    // Every field of the outcome, so an earlier account's patterns never outlive a run that found none.
    await save({ username: '', followers: null, examples: [], ...result, error: null, claimed_at: null, fetched_at: now() })
  } catch (error) {
    console.error('[acuan tulisan] gagal:', describeError(error))
    // A second failure stops for a day (retryFailedReference): every try scrapes Instagram again.
    await save({ status: row.attempts >= 2 ? 'failed' : 'pending', error: describeError(error).slice(0, 300), claimed_at: null }).catch(() => undefined)
  }
}
