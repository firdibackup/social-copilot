import 'server-only'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AccountScope } from '../auth'
import type { CaptionWord } from './doc'
import { retimeWords, tts, TtsError } from './engine/server'
import { VideoError } from './error'
import { ffprobePath, joinSound, soundLevels } from './ffmpeg'
import { afterCut, heardEndMs, heardWords, LEVEL_MS, tightParts } from './heard'
import { createVideoAsset } from './media'
import type { VoiceName } from './options'
import { prepareFile } from './prepare'
import { shownOf, spokenOf } from './spoken'

/** A spoken line, stored: its pauses cut short and the silence around it left out. `words` count from its start. */
export interface SpokenLine { assetId: string; durationMs: number; words: CaptionWord[] }

/** Speaks `text`, {shown|spoken} markers and all, and stores it. edge-tts is a free service without a promise: `voice` means it gave nothing after its retries. */
export async function speak(scope: AccountScope, line: { text: string; voice: VoiceName; ratePct: number }, dir: string, signal: AbortSignal): Promise<SpokenLine> {
  const id = randomUUID()
  const spoken = await tts(spokenOf(line.text), line.voice, line.ratePct, { signal, ffprobe: ffprobePath() }).catch((error: unknown) => {
    signal.throwIfAborted()
    throw error instanceof TtsError ? new VideoError('voice', error.message) : error
  })
  const source = join(dir, `${id}.mp3`)
  await writeFile(source, spoken.audio)
  const levels = await soundLevels(source, LEVEL_MS, signal)
  const endMs = heardEndMs(levels, spoken.durationMs)
  const parts = tightParts(levels, endMs)
  const tight = join(dir, `${id}.wav`)
  await joinSound(source, tight, parts, signal)
  const file = await prepareFile(scope.userId, id, tight, dir, { wanted: 'audio', signal })
  await createVideoAsset(scope, { kind: 'audio', origin: 'voice', title: shownOf(line.text).slice(0, 80), file }, id)
  const durationMs = Math.min(file.duration_ms, afterCut(parts, endMs))
  const words = heardWords(spoken.words, levels, endMs).map((word) => ({ ...word, startMs: Math.min(durationMs, afterCut(parts, word.startMs)), endMs: Math.min(durationMs, afterCut(parts, word.endMs)) }))
  return { assetId: id, durationMs, words: line.text.includes('{') ? retimeWords(words, shownOf(line.text)) : words }
}
