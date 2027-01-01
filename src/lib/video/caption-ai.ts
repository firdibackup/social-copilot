import 'server-only'
import type { Locale } from '@/i18n/locale-config'
import { loadBrandContext, runLogged } from '../ai'
import type { AccountScope } from '../auth'
import { getBillingCatalog } from '../billing-catalog'
import { getCurrentPeriod } from '../billing'
import { getContentLanguage } from '../brand'
import { CAPTION_MAX_LENGTH } from '../caption'
import { buildCaptionEditMessages, parseCaption } from '../content-ai'
import { chatCompletion } from '../nine-router'
import { db, unwrap } from '../supabase'
import { text } from './api'
import type { VideoDoc } from './doc'
import { VideoError } from './error'
import { CAPTION_TASKS, type CaptionTask } from './options'
import { loadVideoProject } from './projects'

/** Free first captions a user may have in a day, so making empty projects is no way to free writing. */
const FREE_A_DAY = 20
const MATERIAL_MAX = 4000

const INSTRUCTIONS: Record<CaptionTask, string> = {
  write: [
    'Tulis caption Reels untuk video dengan isi di bawah. Baris pertama paling banyak 100 karakter, menyebut hal utama yang dibahas dan membuat orang mau menonton.',
    'Lanjutkan dengan 1-2 paragraf pendek berisi inti videonya, satu ajakan sederhana, lalu 3-5 hashtag yang sesuai topik di baris terakhir.',
    'Pakai hanya fakta yang ada di isi video. Kalau isinya sedikit, tulis caption yang singkat dan jangan mengarang nama, angka, atau hasil.',
  ].join(' '),
  polish: 'Perbagus kata-katanya supaya lebih enak dibaca dan lebih menarik, dengan gaya bicara yang sama. Baris pertama harus kuat. Pertahankan semua fakta, sebutan akun, tautan, sumber, dan hashtag.',
  correct: 'Betulkan hanya salah ketik, ejaan, tanda baca, dan huruf besar. Jangan mengubah pilihan kata, gaya, urutan, sebutan akun, tautan, sumber, atau hashtag.',
}

/** What the video says and shows, as the material for its caption. */
export function captionMaterial(title: string, doc: Pick<VideoDoc, 'captions' | 'texts'>, source: { title: string; source: string } | null): string {
  const spoken = doc.captions.words.map((word) => word.text).join(' ').replace(/\s+/g, ' ').trim()
  const shown = [...new Set(doc.texts.map((item) => item.text.replace(/\s+/g, ' ').trim()).filter(Boolean))].join('\n')
  return [
    `Judul proyek: ${title}`,
    source && `Berita yang dibahas: ${source.title} (${source.source})`,
    spoken && `Yang diucapkan:\n${spoken}`,
    shown && `Teks di layar:\n${shown}`,
  ].filter(Boolean).join('\n\n').slice(0, MATERIAL_MAX)
}

/** Whether this project's next AI caption costs nothing: each video gets its first one along. */
async function isFree(userId: string, projectId: string): Promise<boolean> {
  const written = () => db().from('ai_generations').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('task', 'caption_edit')
  const [mine, today] = await Promise.all([
    written().eq('input->>projectId', projectId).eq('status', 'ok'),
    written().not('input->>projectId', 'is', null).eq('credits', 0).gte('created_at', new Date(Date.now() - 86_400_000).toISOString()),
  ])
  unwrap(mine)
  unwrap(today)
  return mine.count === 0 && (today.count ?? 0) < FREE_A_DAY
}

/** What the next AI caption costs: 0 for the first of a video, credits after it, null when it takes one of a free account's revisions. */
export async function captionCost(userId: string, projectId: string): Promise<number | null> {
  if (await isFree(userId, projectId)) return 0
  return await getCurrentPeriod(userId) ? (await getBillingCatalog()).catalog.rates.caption_edit : null
}

export async function writeReelCaption(scope: AccountScope, projectId: string, body: Record<string, unknown>, locale: Locale): Promise<string> {
  const task = CAPTION_TASKS.find((one) => one === body.task)
  const caption = text(body.caption, CAPTION_MAX_LENGTH * 2)
  if (!task || (task !== 'write' && !caption)) throw new VideoError('invalid_doc')
  const { userId, accountId } = scope
  const { title, doc, source } = await loadVideoProject(scope, projectId)
  const [free, language] = await Promise.all([isFree(userId, projectId), getContentLanguage(userId, accountId, locale)])
  const instruction = task === 'write' ? `${INSTRUCTIONS.write}\n\n${captionMaterial(title, doc, source)}` : INSTRUCTIONS[task]
  const before = task === 'write' ? '' : caption
  return runLogged(userId, 'caption_edit', { projectId, task, caption: before }, async () => {
    const brand = await loadBrandContext(userId)
    return parseCaption(await chatCompletion(buildCaptionEditMessages(before, instruction, brand, language)))
  }, free ? { cost: 0 } : {})
}
