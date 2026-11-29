import 'server-only'
import { readJson, runLogged } from './ai'
import { findCompetitors, fetchProfilePosts, getCachedCompetitors, saveCachedCompetitors, type Competitor, type CompetitorSearch } from './apify'
import { getBrandFields } from './brand'
import { getConnectedAccountId, getConnection } from './connection'
import {
  canRequest,
  EDITORIAL_STATUSES,
  editorialGuide,
  MAX_CAROUSELS_READ,
  MAX_EXAMPLES,
  MAX_SLIDES_READ,
  parseUsername,
  pickCarousels,
  pickExamples,
  readChoice,
  readExample,
  type EditorialCandidate,
  type EditorialExample,
  type EditorialReference,
  type EditorialStatus,
} from './editorial-options'
import { describeError } from './errors'
import { chatCompletion, type ContentPart } from './nine-router'
import { toReferenceDataUrl } from './slide-image'
import { db, unwrap } from './supabase'
import { fetchImage } from './web-fetch'

/**
 * Brand › Akun acuan tulisan, the worker's side: find one public account in the brand's niche (or take the one the
 * owner named), scrape its recent posts once with Apify, read the slides of its best carousels and keep their
 * editorial patterns. The writer side (editorialForPrompt) only reads what is stored.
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

/** Apify's synchronous runs stop at 300 s; nobody waits on the worker. */
const WORKER_SEARCH_TIMEOUT_MS = 280_000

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
 * brand analysed before this feature gets its reference the first time it writes; the request does not wait for it.
 */
export async function editorialForPrompt(userId: string, accountId: string | undefined, query: string): Promise<{ guide: string; used: number }> {
  if (!accountId) return { guide: '', used: 0 }
  try {
    const reference = await getEditorialReference(userId, accountId)
    if (!reference) {
      await ensureEditorialReference(userId, accountId)
      return { guide: '', used: 0 }
    }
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
 * Where to look: accounts the AI knows in the brand's niche (checked against Instagram, so an invented one drops
 * out) and keywords for Instagram's account search, which matches names only and finds small accounts.
 */
async function searchPlan(brand: string): Promise<{ accounts: string[]; keywords: string[] }> {
  const answer = await chatCompletion([
    { role: 'system', content: 'Kamu membantu mencari akun Instagram sejenis untuk dipelajari cara menulis carouselnya. Jawab JSON saja.' },
    { role: 'user', content: [
      'Brand:', brand, '',
      'Cari akun Instagram edukatif sejenis yang rutin membuat carousel tips/edukasi untuk audiens yang mirip, sebaiknya di negara dan bahasa yang sama, dengan skala yang masuk akal (bukan selalu yang terbesar).',
      '1. "accounts": sampai 6 username yang benar-benar kamu ketahui ada (tanpa @). Jangan mengarang; kosongkan kalau tidak yakin.',
      '2. "keywords": 2 kata kunci pencarian akun (1–3 kata, tanpa nama brand ini).',
      'Format: {"accounts": ["…"], "keywords": ["…", "…"]}',
    ].join('\n') },
  ], undefined, undefined, undefined, 'low')
  const json = readJson(answer)
  const list = (value: unknown, max: number) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') .slice(0, max) : []
  return {
    accounts: list(json?.accounts, 6).map(parseUsername).filter((name): name is string => name !== null),
    keywords: list(json?.keywords, 2).map((word) => word.trim().slice(0, 60)).filter((word) => word.length > 1),
  }
}

async function searchAccounts(search: CompetitorSearch, max: number): Promise<Competitor[]> {
  const cached = await getCachedCompetitors(search, max).catch(() => null)
  if (cached) return cached
  const found = await findCompetitors(search, max, undefined, WORKER_SEARCH_TIMEOUT_MS)
  await saveCachedCompetitors(search, max, found).catch(() => undefined)
  return found
}

const summaryOf = (account: Competitor) => {
  const posts = account.recentPosts
  const carousels = posts.filter((post) => post.type === 'Sidecar').length
  const likes = posts.map((post) => post.likes).filter((value): value is number => value !== null)
  return {
    username: account.username,
    name: account.name,
    bio: account.bio,
    followers: account.followers,
    posts: account.postsCount,
    recentCarousels: `${carousels}/${posts.length}`,
    medianLikes: likes.length ? likes.sort((a, b) => a - b)[Math.floor(likes.length / 2)] : null,
    captions: posts.slice(0, 3).map((post) => post.caption.slice(0, 160)),
  }
}

/** The AI's pick among the accounts found, judged on fit and carousel quality before size; null when none fits. */
async function chooseAccount(brand: string, accounts: Competitor[]) {
  const answer = await chatCompletion([
    { role: 'system', content: 'Kamu memilih satu akun Instagram yang carouselnya layak dipelajari sebuah brand. Jawab JSON saja.' },
    { role: 'user', content: [
      'Brand:', brand, '',
      'Kandidat (data publik):', JSON.stringify(accounts.map(summaryOf)), '',
      'Yang dipelajari hanya CARA MENULIS carousel (hook, urutan isi, CTA), bukan bisnisnya. Pilih SATU akun dengan pertimbangan berurutan: (1) topik dan audiens paling mirip; (2) rutin membuat carousel edukatif (minimal 2 carousel di post terbaru), bukan hanya foto atau Reels; (3) interaksi konsisten di beberapa post, bukan satu yang viral; (4) jumlah follower hanya sinyal tambahan.',
      'Skala hanya jadi masalah kalau model bisnisnya beda jauh dan akan menyesatkan cara bicara (mis. agen properti lokal meniru developer nasional). Kreator atau media edukatif besar dengan topik dan audiens yang sama tetap boleh dipilih.',
      'Kalau tidak ada yang cukup cocok, isi "username" dengan null. Jangan memaksakan akun yang salah.',
      'Format: {"username": "…" | null, "reason": "1–2 kalimat", "candidates": [{"username": "…", "fit": true|false, "reason": "singkat"}]}',
    ].join('\n') },
  ], undefined, undefined, undefined, 'low')
  return readChoice(readJson(answer), accounts.map((account) => ({ username: account.username, followers: account.followers })))
}

const READ_TASK = [
  'Ini slide-slide satu carousel Instagram dari akun lain (berurutan), beserta caption-nya. Baca tulisan di setiap slide.',
  'Tugasmu menjelaskan POLA penulisannya supaya brand lain bisa belajar cara menyampaikan, bukan isinya.',
  'Tulis dalam bahasa Indonesia, umum dan bisa dipakai brand lain: jangan menyebut nama akun, merek, produk, harga, angka, promo, atau klaim dari carousel ini.',
  'Kalau carousel ini bukan edukasi/tips/penjelasan (mis. dokumentasi acara, cerita foto, iklan produk), jawab {"educational": false} saja.',
  'Format JSON: {"educational": true, "hook": "bentuk hook-nya, mis. angka + kesalahan umum + akibatnya", "structure": ["fungsi slide 1", "fungsi slide 2", …], "angle": "sudut bahasan", "benefit": "manfaat untuk pembaca", "cta": "cara slide terakhir mengajak bertindak", "pattern": "satu pola yang paling layak diadaptasi, termasuk cara hook dibayar"}',
].join('\n')

/** One carousel's patterns, read from its slides. Images are sent once and never stored. */
async function readCarousel(caption: string, images: string[]): Promise<ReturnType<typeof readExample>> {
  const parts: ContentPart[] = [{ type: 'text', text: READ_TASK }, { type: 'text', text: `Caption: ${caption.slice(0, 600) || '(kosong)'}` }]
  for (const [index, url] of images.slice(0, MAX_SLIDES_READ).entries()) {
    try {
      const { bytes } = await fetchImage(url, 8 * 1024 * 1024)
      parts.push({ type: 'text', text: `Slide ${index + 1}` }, { type: 'image_url', image_url: { url: await toReferenceDataUrl(bytes) } })
    } catch {
      // An expired or blocked slide is skipped; the others still show the pattern.
    }
  }
  if (!parts.some((part) => part.type === 'image_url')) return null
  return readExample(readJson(await chatCompletion([{ role: 'user', content: parts }])))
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
      let followers: number | null = null
      if (username) {
        followers = (await searchAccounts({ kind: 'username', usernames: [username] }, 1))[0]?.followers ?? null
      } else {
        const found = new Map<string, Competitor>()
        const plan = await searchPlan(brand)
        const keep = (accounts: Competitor[]) => {
          for (const account of accounts) if (account.username !== ownUsername) found.set(account.username, account)
        }
        if (plan.accounts.length > 0) keep(await searchAccounts({ kind: 'username', usernames: plan.accounts }, 5))
        for (const keyword of plan.keywords) {
          // Each search takes a minute or two: stop once there are enough to choose from.
          if (found.size >= 5) break
          keep(await searchAccounts({ kind: 'keyword', keyword }, 5))
        }
        if (found.size === 0) return { status: 'none' as const, reason: 'Tidak menemukan akun sejenis di Instagram.', candidates: [] }
        const choice = await chooseAccount(brand, [...found.values()])
        candidates = choice.candidates
        if (!choice.username) return { status: 'none' as const, reason: choice.reason || 'Tidak ada akun yang cukup cocok.', candidates }
        username = choice.username
        reason = choice.reason
        followers = found.get(username)?.followers ?? null
      }
      const posts = await fetchProfilePosts(username)
      const picked = pickCarousels(posts.map((post) => ({
        permalink: post.permalink, caption: post.caption, images: post.images, likes: post.likes ?? null, comments: post.comments ?? null,
      }), MAX_CAROUSELS_READ))
      const examples: EditorialExample[] = []
      for (const carousel of picked) {
        if (examples.length >= MAX_EXAMPLES) break
        const reading = await readCarousel(carousel.caption, carousel.images).catch(() => null)
        if (reading) examples.push({ permalink: carousel.permalink, likes: carousel.likes, comments: carousel.comments, lift: carousel.lift, slides: carousel.images.length, ...reading })
      }
      if (examples.length === 0) {
        return { status: 'none' as const, username, followers, reason: `@${username} tidak punya carousel yang bisa dibaca.`, candidates }
      }
      return { status: 'ready' as const, username, followers, reason, candidates, examples }
    }, { unmetered: true, logOutput: (value) => ({ status: value.status, username: 'username' in value ? value.username : null, examples: 'examples' in value ? value.examples?.length ?? 0 : 0 }) })
    // Every field of the outcome, so an earlier account's patterns never outlive a run that found none.
    await save({ username: '', followers: null, examples: [], ...result, error: null, claimed_at: null, fetched_at: now() })
  } catch (error) {
    console.error('[acuan tulisan] gagal:', describeError(error))
    // A second failure stops: every try scrapes Instagram again.
    await save({ status: row.attempts >= 2 ? 'failed' : 'pending', error: describeError(error).slice(0, 300), claimed_at: null }).catch(() => undefined)
  }
}
