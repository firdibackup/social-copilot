import 'server-only'
import { randomUUID } from 'node:crypto'
import { AiOutputError, readJson, snippetOf } from '../ai'
import type { ContentLanguage } from '../ai-language'
import { calmHook, type BoostStory } from '../boost-script'
import type { BrandContext } from '../brand-options'
import { writerCompletion } from '../content-ai'
import { clip } from '../script-options'
import { TEMPLATE_CAPTION_MAX } from '../template-fill-ai'
import { VideoError } from './error'
import { VOICE_TEXT_MAX, type ReelScene } from './options'
import { buildReelMessages, ON_SCREEN_MAX, REEL_SCENES, REEL_WORDS, reelFixMessage, reelSourceLine, SCENE_WORDS_MAX } from './reel-prompt'

export interface ReelScript { scenes: ReelScene[]; caption: string; sensitive: boolean }

const flat = (value: unknown, max: number) => typeof value === 'string' ? clip(value.replace(/\s+/g, ' ').trim(), max) : ''
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length

/** Digits only, without the zeros behind them: "Rp1.500.000", "1,5" and "1,50" all start as "15". */
const digits = (text: string) => text.replace(/\D/g, '')
const numbersIn = (text: string) => (text.match(/\d[\d.,:/]*/g) ?? []).map(digits).filter(Boolean)

/** Numbers of two digits and up that the story doesn't have. A single digit is usually a count ("3 hal"). */
export function unknownNumbers(text: string, story: BoostStory): string[] {
  const known = numbersIn([story.title, story.summary, story.article, story.date].join(' '))
  const same = (wanted: string) => known.some((number) => number === wanted || number.replace(/0+$/, '') === wanted.replace(/0+$/, ''))
  return [...new Set(numbersIn(text).filter((number) => number.length > 1 && !same(number)))]
}

/** The script in the model's answer, with what must be there put back: the source line in the caption. */
export function parseReelAnswer(content: string, story: BoostStory, language: ContentLanguage): ReelScript {
  const answer = readJson(content)
  const listed: unknown[] = Array.isArray(answer?.adegan) ? answer.adegan : []
  const scenes = listed.slice(0, REEL_SCENES.max).flatMap((value): ReelScene[] => {
    const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    const voice = flat(row.suara, VOICE_TEXT_MAX)
    const queries: unknown[] = Array.isArray(row.cari) ? row.cari : []
    return voice ? [{ id: randomUUID(), voice, onScreen: flat(row.layar, ON_SCREEN_MAX), queries: [...new Set(queries.map((query) => flat(query, 60)).filter(Boolean))].slice(0, 2), scene: flat(row.gambar, 400) }] : []
  })
  if (!answer || !scenes.length) throw new AiOutputError(snippetOf(content))
  scenes[0] = { ...scenes[0], onScreen: calmHook(scenes[0].onScreen) }
  const source = reelSourceLine(story, language)
  let caption = typeof answer.caption === 'string' ? answer.caption.replace(/\r\n/g, '\n').trim() : ''
  if (!caption.includes(story.url)) caption = `${clip(caption, TEMPLATE_CAPTION_MAX - source.length - 2)}\n\n${source}`.trim()
  return { scenes, caption: clip(caption, TEMPLATE_CAPTION_MAX), sensitive: answer.sensitif === true }
}

/** What is wrong with a script, in words the model can act on. */
export function reelIssues({ scenes, caption }: ReelScript, story: BoostStory): string[] {
  const total = scenes.reduce((sum, scene) => sum + wordsIn(scene.voice), 0)
  const invented = unknownNumbers([...scenes.flatMap((scene) => [scene.voice, scene.onScreen]), caption.replaceAll(story.url, '')].join(' '), story)
  return [
    ...(scenes.length < REEL_SCENES.min ? [`Baru ${scenes.length} adegan, paling sedikit ${REEL_SCENES.min}.`] : []),
    ...(total < REEL_WORDS.min || total > REEL_WORDS.max ? [`Seluruh narasi ${total} kata, harus 75–110 kata.`] : []),
    ...scenes.flatMap((scene, index) => wordsIn(scene.voice) > SCENE_WORDS_MAX ? [`Narasi adegan ${index + 1} terlalu panjang, paling banyak 22 kata.`] : []),
    ...(invented.length ? [`Angka ini tidak ada di berita, hapus atau tulis persis seperti di berita: ${invented.join(', ')}.`] : []),
  ]
}

/** Writes the script, sending it back once when it breaks a rule. A number that isn't in the story is never let through. */
export async function writeReelScript(story: BoostStory, brand: BrandContext | null, language: ContentLanguage, signal: AbortSignal): Promise<ReelScript> {
  const messages = buildReelMessages(story, brand, language)
  const first = await writerCompletion(messages, signal, undefined, 'low')
  let script: ReelScript | null = null
  let issues = ['Jawabannya bukan JSON dengan daftar "adegan" yang berisi "suara".']
  try {
    script = parseReelAnswer(first, story, language)
    issues = reelIssues(script, story)
  } catch (error) {
    if (!(error instanceof AiOutputError)) throw error
  }
  if (!issues.length) return script!
  const second = parseReelAnswer(await writerCompletion([...messages, { role: 'user', content: reelFixMessage(first, issues) }], signal, undefined, 'low'), story, language)
  const text = second.scenes.flatMap((scene) => [scene.voice, scene.onScreen]).join(' ')
  if (second.scenes.length < 3 || unknownNumbers(text, story).length) throw new VideoError('script', reelIssues(second, story).join(' '))
  return second
}
