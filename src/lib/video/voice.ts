import 'server-only'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AccountScope } from '../auth'
import type { CaptionWord } from './doc'
import { retimeWords, tts, TtsError } from './engine/server'
import { VideoError } from './error'
import { ffprobePath, soundLevels } from './ffmpeg'
import { heardWords, LEVEL_MS } from './heard'
import { createVideoAsset } from './media'
import type { VoiceName } from './options'
import { prepareFile } from './prepare'
import { shownOf, spokenOf } from './spoken'

/** A spoken line, stored. `words` count from the line's own start. */
export interface SpokenLine { assetId: string; durationMs: number; words: CaptionWord[] }

/** Speaks `text`, {shown|spoken} markers and all, and stores it. edge-tts is a free service without a promise: `voice` means it gave nothing after its retries. */
export async function speak(scope: AccountScope, line: { text: string; voice: VoiceName; ratePct: number }, dir: string, signal: AbortSignal): Promise<SpokenLine> {
  const id = randomUUID()
  const spoken = await tts(spokenOf(line.text), line.voice, line.ratePct, { signal, ffprobe: ffprobePath() }).catch((error: unknown) => {
    signal.throwIfAborted()
    throw error instanceof TtsError ? new VideoError('voice', error.code) : error
  })
  const source = join(dir, `${id}.mp3`)
  await writeFile(source, spoken.audio)
  const file = await prepareFile(scope.userId, id, source, dir, { wanted: 'audio', signal })
  await createVideoAsset(scope, { kind: 'audio', origin: 'voice', title: shownOf(line.text).slice(0, 80), file }, id)
  const words = heardWords(spoken.words, await soundLevels(source, LEVEL_MS, signal), file.duration_ms)
  return { assetId: id, durationMs: file.duration_ms, words: line.text.includes('{') ? retimeWords(words, shownOf(line.text)) : words }
}
