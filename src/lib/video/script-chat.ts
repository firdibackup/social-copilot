import 'server-only'
import { AiOutputError, quote, runLogged, snippetOf } from '../ai'
import { languagePrompt, type ContentLanguage } from '../ai-language'
import type { AccountScope } from '../auth'
import { loadBoostSource } from '../boost-job'
import type { BoostStory } from '../boost-script'
import { describeError } from '../errors'
import type { ChatMessage } from '../nine-router'
import { db, unwrap } from '../supabase'
import { getTikTokTrend } from '../tiktok-trends'
import { canMakeReels } from './access'
import { text } from './api'
import { VideoError } from './error'
import { reelDraft, saveReelDraft } from './jobs'
import { loadVideoProject } from './projects'
import { strangeAmounts, strangeNames } from './reel-facts'
import { askWriters, HONEST, NARRATORS, SPEAKING, toldStory } from './reel-narration'
import { CHAT_MESSAGE_MAX, SCRIPT_MAX, scriptLines, scriptProblem, scriptText, spokenSeconds, spokenWords, type ScriptTurn } from './reel-text'
import { storyOf } from './tiktok-source'
import { backgroundOn } from './wikipedia'

/** The chat beside the script: its owner says what is wrong with it, Mimo changes it. Costs nothing, like the script itself. */

const CHAT_DAILY = 60
/** The answer comes within one request, so it may not take as long as the worker's. */
const ANSWER_MS = 100_000
const SOURCE_MS = 12_000
const REMEMBERED = 10

const EDITOR = `Kamu Mimo, teman menulis di aplikasi ini. Pemilik akun sedang membaca naskah video pendek yang nanti dibacakan SATU suara di atas gambar, dan mengobrol denganmu supaya naskahnya pas. Kerjakan permintaannya pada NASKAH SEKARANG.

MENGUBAH
- Cari dulu baris mana yang membuat dia merasa begitu, lalu perbaiki sampai bedanya terasa waktu dibaca keras-keras. "Kaku" berarti kalimat tulisan atau siaran pers: ucapkan ulang seperti orang bercerita. "Aneh" berarti sambungannya loncat, kata yang tidak biasa diucapkan, atau kalimat yang membuat orang bertanya maksudnya.
- Luwes bukan berarti dipotong-potong. Jumlah barisnya tetap kira-kira sama, tiap kalimat menyambung dari kalimat sebelumnya, dan tidak ada deretan kalimat 3 sampai 5 kata berturut-turut, karena itu malah terdengar seperti daftar. Sebut sebabnya lalu akibatnya dalam satu napas kalau memang satu gagasan.
- Baris yang tidak perlu berubah disalin persis. Kalau permintaannya hanya soal satu bagian, hanya bagian itu yang berubah. Kalau soal seluruh naskah, seluruhnya boleh ditulis ulang.
- Alur, hook, kesimpulan, dan panjangnya dijaga, kecuali dia minta lain. "Lebih singkat" tanpa angka berarti sekitar seperempat lebih pendek.
- Satu baris satu kalimat. Baris bab diawali "# ".
- Sebagian baris mungkin dia tulis sendiri: jangan kembalikan ke tulisan lama.
- Permintaannya menang atas CARA BICARA (misalnya dia mau "gue" atau bahasa yang lebih formal), tidak pernah atas JUJUR.
- Fakta yang dia sebut sendiri di obrolan boleh dipakai. Kalau dia minta fakta yang tidak ada di bahan dan tidak dia sebut, jangan dikarang: bilang terus terang dan minta dia menuliskannya.

MENJAWAB SAJA
Kalau dia hanya bertanya atau minta pendapat, jawab tanpa mengubah naskah. Kalau permintaannya tidak jelas, tanya satu hal singkat. Gambar, suara, musik, dan gaya teks dipilih setelah naskah disetujui dan bisa diubah di editor. Urusan di luar naskah ini ditolak ramah dalam satu kalimat.

${SPEAKING}

${HONEST}

JAWABAN
BALASAN: satu atau dua kalimat pendek untuk pemilik akun, seluruhnya paling banyak 25 kata, dalam bahasa yang dia pakai: apa yang kamu ubah dan kenapa, atau jawaban pertanyaannya. Langsung ke isinya, tanpa memuji, tanpa tanda pisah panjang, tanpa menyalin naskah.
NASKAH:
naskah lengkap yang baru, satu kalimat per baris, tanpa nomor dan tanpa catatan.
Kalau naskahnya tidak berubah, bagian NASKAH tidak ditulis.`

const IN_ENGLISH = 'The script is in plain spoken English and stays so. Keep the keys BALASAN and NASKAH and the "# " marks as they are. Write BALASAN in the language the owner writes in, whatever the script is in.'

export function buildScriptChatMessages(story: BoostStory | null, script: string, turns: readonly ScriptTurn[], message: string, language: ContentLanguage): ChatMessage[] {
  const said = scriptLines(script).map((line) => line.text).join(' ')
  const now = [
    'BAHAN',
    ...(story
      ? [`judul: ${quote(story.title)}`, `tanggal: ${story.date || 'tidak diketahui'}`, `isi: ${quote(`${story.summary}\n${story.article}`)}`]
      : ['Sudah tidak bisa dibuka. Pakai hanya fakta yang ada di naskah dan yang disebut pemilik akun.']),
    '', `NASKAH SEKARANG (${spokenWords(said)} kata, sekitar ${spokenSeconds(said)} detik)`, script.trim(),
    '', 'PERMINTAAN PEMILIK AKUN', message,
  ].join('\n')
  return [
    { role: 'system', content: language === 'en' ? `${EDITOR.replace(/bahasa Indonesia/gi, 'English')}\n\n${IN_ENGLISH}` : languagePrompt(EDITOR, language) },
    ...turns.slice(-REMEMBERED).filter((turn) => turn.text).map(({ from, text: content }): ChatMessage => ({ role: from === 'owner' ? 'user' : 'assistant', content: from === 'owner' ? content : `BALASAN: ${content}` })),
    { role: 'user', content: now },
  ]
}

/** What Mimo says, and the new script when it wrote one. */
export function readScriptAnswer(answer: string): { reply: string; script: string | null } {
  const plain = answer.replace(/```\w*/g, '').replaceAll('**', '').trim()
  const mark = /^[ \t]*NASKAH[ \t]*:?[ \t]*$/imu.exec(plain) ?? /^[ \t]*NASKAH[ \t]*:/imu.exec(plain)
  const reply = (mark ? plain.slice(0, mark.index) : plain).replace(/^\s*BALASAN\s*:\s*/i, '').replace(/\s*—\s*/g, ', ').trim().slice(0, CHAT_MESSAGE_MAX * 2)
  const rows = mark ? plain.slice(mark.index + mark[0].length).split('\n').map((row) => row.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '')) : []
  const script = scriptText(scriptLines(rows.join('\n'))) || null
  if (!reply && !script) throw new AiOutputError(snippetOf(answer))
  return { reply, script }
}

/** What the story behind a script says, or null when it can't be read any more: the script itself is then all there is to go by. */
async function readStory(payload: Record<string, unknown>, signal: AbortSignal): Promise<BoostStory | null> {
  const { trendId, tiktok } = payload
  const locale = payload.language === 'en' ? 'en' : 'id'
  if (typeof trendId !== 'string') return null
  try {
    if (!tiktok) return (await loadBoostSource(trendId, locale, signal))?.story ?? null
    const trend = await getTikTokTrend(trendId)
    if (!trend?.material) return null
    return toldStory(storyOf(trend, trend.material, tiktok as Parameters<typeof storyOf>[2], locale, await backgroundOn(trend.subject, `${trend.title} ${trend.material}`)))
  } catch (error) {
    console.error('[video] bahan naskah gagal dibaca untuk obrolan:', describeError(error))
    return null
  }
}

/** Numbers and names in the new script that neither its story, the script before it nor its owner named. */
export function unsureFacts(script: string, before: string, said: readonly string[], story: BoostStory | null, language: ContentLanguage): string[] {
  const known = { title: '', summary: '', date: '', source: '', ...story, article: [story?.article, before, ...said].filter(Boolean).join('\n') }
  const names = language === 'en' ? [] : script.split('\n').flatMap((line) => strangeNames(line.replace(/^#+\s*/, ''), known)).filter((word) => word.length > 3 && !/\d/.test(word))
  return [...new Set([...strangeAmounts(script, known).map((shown) => shown.replace(/[.,]+$/, '')), ...names])]
}

async function assertRoomToday(userId: string): Promise<void> {
  const asked = await db().from('ai_generations').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('input->>reelScriptChat', 'true').gte('created_at', new Date(Date.now() - 86_400_000).toISOString())
  unwrap(asked)
  if ((asked.count ?? CHAT_DAILY) >= CHAT_DAILY) throw new VideoError('daily_limit')
}

/** One message to Mimo about the script as it stands on the screen. The answer is stored before it is sent, so a page that was left has lost nothing. */
export async function askScriptChat(scope: AccountScope, projectId: string, body: Record<string, unknown>): Promise<{ text: string; chat: ScriptTurn[] }> {
  const { userId } = scope
  const message = text(body.message, CHAT_MESSAGE_MAX)
  const script = typeof body.text === 'string' ? body.text : ''
  if (!message) throw new VideoError('script_chat')
  if (!script.trim()) throw new VideoError('script_short')
  if (script.length > SCRIPT_MAX) throw new VideoError('script_long')
  await loadVideoProject(scope, projectId)
  const found = await reelDraft(userId, projectId)
  if (!found) throw new VideoError('script_missing')
  if (!(await canMakeReels(userId))) throw new VideoError('reels_closed')
  await assertRoomToday(userId)

  const { payload } = found
  const turns = found.draft.chat ?? []
  const language: ContentLanguage = payload.language === 'en' || payload.language === 'mixed' ? payload.language : 'id'
  const signal = AbortSignal.timeout(ANSWER_MS)
  const answer = await runLogged(userId, 'content', { reelScriptChat: true, projectId, chars: message.length }, async () => {
    const story = await readStory(payload, AbortSignal.any([signal, AbortSignal.timeout(SOURCE_MS)]))
    const messages = buildScriptChatMessages(story, script, turns, message, language)
    const said = [...turns.filter((turn) => turn.from === 'owner').map((turn) => turn.text), message]
    const read = (raw: string) => {
      const { reply, script: next } = readScriptAnswer(raw)
      return { raw, reply, next, problem: next && scriptProblem(next), unsure: next ? unsureFacts(next, script, said, story, language) : [] }
    }
    const first = read(await askWriters(NARRATORS, messages, signal))
    if (!first.problem && !first.unsure.length) return first
    const wrong = [
      first.problem === 'script_short' && 'Naskahnya terlalu pendek untuk dijadikan video: paling sedikit 4 baris dan 40 kata.',
      first.problem === 'script_long' && 'Naskahnya terlalu panjang: paling lama 170 detik.',
      first.problem === 'script_line' && 'Ada baris yang lebih dari 300 huruf. Pecah.',
      first.unsure.length > 0 && `Ini tidak ada di bahan, naskah, atau obrolan: ${first.unsure.join(', ')}. Hapus atau pakai yang ada.`,
    ].filter(Boolean).join('\n- ')
    try {
      const second = read(await askWriters(NARRATORS, [...messages, { role: 'assistant', content: first.raw }, { role: 'user', content: `Jawabanmu belum bisa dipakai:\n- ${wrong}\nPerbaiki itu saja dan kirim ulang BALASAN dan NASKAH lengkap. BALASAN tetap menjawab permintaan pemilik akun, tanpa menyebut perbaikan ini.` }], signal))
      if (second.next && !second.problem && (first.problem || second.unsure.length <= first.unsure.length)) return second
    } catch (error) {
      if (first.problem) throw error
      console.error('[video] perbaikan obrolan naskah gagal, pakai jawaban pertama:', describeError(error))
    }
    if (first.problem) throw new VideoError('script_chat', first.problem)
    return first
  }, { cost: 0, model: NARRATORS[0], logOutput: () => null }).catch((error: unknown) => {
    throw error instanceof AiOutputError ? new VideoError('script_chat', error.snippet) : signal.aborted ? new VideoError('busy') : error
  })

  const after = answer.next && answer.next !== scriptText(scriptLines(script)) ? answer.next : null
  // The project may have got another script from a second tab meanwhile; this answer was about the old one.
  if ((await reelDraft(userId, projectId))?.jobId !== found.jobId) throw new VideoError('script_missing')
  const chat: ScriptTurn[] = [
    ...(after ? turns.map(({ from, text: words }) => ({ from, text: words })) : turns),
    { from: 'owner', text: message },
    { from: 'mimo', text: answer.reply, ...(after && { change: { before: script, after } }), ...(after && answer.unsure.length > 0 && { unsure: answer.unsure }) },
  ]
  const draft = { ...found.draft, text: after ?? script, chat }
  await saveReelDraft(userId, found.jobId, draft)
  return { text: draft.text, chat }
}
