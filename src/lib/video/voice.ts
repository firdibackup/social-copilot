import 'server-only'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AccountScope } from '../auth'
import type { CaptionWord } from './doc'
import { tts, TtsError } from './engine/server'
import { VideoError } from './error'
import { ffprobePath } from './ffmpeg'
import { createVideoAsset } from './media'
import type { VoiceName } from './options'
import { prepareFile } from './prepare'

/** A spoken line, stored. `words` count from the line's own start. */
export interface SpokenLine { assetId: string; durationMs: number; words: CaptionWord[] }

/** Speaks `text` and stores it. edge-tts is a free service without a promise: `voice` means it gave nothing after its retries. */
export async function speak(scope: AccountScope, line: { text: string; voice: VoiceName; ratePct: number }, dir: string, signal: AbortSignal): Promise<SpokenLine> {
  const id = randomUUID()
  const spoken = await tts(line.text, line.voice, line.ratePct, { signal, ffprobe: ffprobePath() }).catch((error: unknown) => {
    signal.throwIfAborted()
    throw error instanceof TtsError ? new VideoError('voice', error.code) : error
  })
  const source = join(dir, `${id}.mp3`)
  await writeFile(source, spoken.audio)
  const file = await prepareFile(scope.userId, id, source, dir, { wanted: 'audio', signal })
  await createVideoAsset(scope, { kind: 'audio', origin: 'voice', title: line.text.slice(0, 80), file }, id)
  return { assetId: id, durationMs: file.duration_ms, words: spoken.words.map((word) => ({ ...word, endMs: Math.min(word.endMs, file.duration_ms) })) }
}
