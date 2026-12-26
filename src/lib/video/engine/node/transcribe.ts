/**
 * Subtitles from an uploaded video's speech, with faster-whisper on the CPU. Heavy: run one at a time, never next
 * to a render (see the measurements in the hand-over notes).
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CaptionWord } from '../../doc'
import { ffmpeg, input, output, run, type RunOptions } from './media'

export class TranscribeError extends Error {
  constructor(readonly code: 'whisper_missing' | 'whisper_failed', detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'TranscribeError'
  }
}

const SCRIPT = `
import json, sys
try:
    from faster_whisper import WhisperModel
except ImportError:
    sys.exit("NO_FASTER_WHISPER")
path, model, language = sys.argv[1], sys.argv[2], sys.argv[3]
engine = WhisperModel(model, device="cpu", compute_type="int8", cpu_threads=2, num_workers=1)
segments, info = engine.transcribe(path, language=language or None, word_timestamps=True, vad_filter=True, beam_size=1)
words = []
for segment in segments:
    for word in segment.words or []:
        text, end = word.word, round(word.end * 1000)
        # A piece without a space in front continues the word before it ("18" + ".000").
        if words and text and not text.startswith(" "):
            words[-1]["text"] += text.strip()
            words[-1]["endMs"] = end
        elif text.strip():
            words.append({"text": text.strip(), "startMs": round(word.start * 1000), "endMs": end})
sys.stdout.write(json.dumps({"language": info.language, "words": words}))
`

export interface TranscribeOptions extends RunOptions {
  /** Python that has faster-whisper; WHISPER_PYTHON, else python3. */
  python?: string
  model?: 'tiny' | 'base' | 'small'
  /** '' detects it. */
  language?: string
}

/** Words timed from the start of the file. */
export async function transcribe(file: string, options: TranscribeOptions = {}): Promise<{ language: string; words: CaptionWord[] }> {
  const dir = await mkdtemp(join(tmpdir(), 'stt-'))
  try {
    const wav = join(dir, 'speech.wav')
    await ffmpeg([...input(file), '-vn', '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output(wav)], options)
    const python = options.python || process.env.WHISPER_PYTHON || 'python3'
    try {
      const { stdout } = await run(python, ['-I', '-c', SCRIPT, wav, options.model ?? 'base', options.language ?? 'id'], { timeoutMs: 600_000, ...options })
      return JSON.parse(stdout.toString())
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (/NO_FASTER_WHISPER|ffmpeg_missing/.test(message)) throw new TranscribeError('whisper_missing', 'faster-whisper is not installed for this Python')
      throw new TranscribeError('whisper_failed', message.slice(0, 300))
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
