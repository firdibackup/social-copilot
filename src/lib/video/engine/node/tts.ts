/**
 * Voice-over with edge-tts (free, online, Microsoft's voices), through Python. It can be slow or unreachable, so
 * every call has a time limit, is retried, and fails with a code the editor can explain. Piper is not used: its
 * Indonesian voice data is not licensed for commercial use.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CaptionWord } from '../../doc'
import { pause } from '../../pause'
import { alignBoundaries } from '../words'
import { probe, type RunOptions } from './media'

export const TTS_VOICES = { Ardi: 'id-ID-ArdiNeural', Gadis: 'id-ID-GadisNeural' } as const
export const TTS_MAX_CHARS = 3000
/** The service is sometimes gone for a while: it is asked again over about a minute before it counts as down. */
const RETRY_MS = [2_000, 4_000, 8_000, 16_000, 30_000]

export type TtsErrorCode =
  | 'tts_bad_input' // empty, too long, or an unknown voice
  | 'tts_missing' // Python or edge-tts is not installed: nothing to retry
  | 'tts_timeout'
  | 'tts_unavailable' // the service refused or could not be reached
  | 'tts_no_audio'
  | 'aborted'

export class TtsError extends Error {
  constructor(readonly code: TtsErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'TtsError'
  }
}

const SCRIPT = `
import asyncio, json, sys
try:
    import edge_tts
except ImportError:
    sys.exit(3)

async def main():
    req = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    args = {"rate": req["rate"]}
    try:
        talk = edge_tts.Communicate(req["text"], req["voice"], boundary="WordBoundary", **args)
    except TypeError:
        talk = edge_tts.Communicate(req["text"], req["voice"], **args)
    words = []
    with open(req["out"], "wb") as audio:
        async for chunk in talk.stream():
            if chunk["type"] == "audio":
                audio.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 10000
                words.append({"text": chunk["text"], "startMs": round(start), "endMs": round(start + chunk["duration"] / 10000)})
    sys.stdout.write(json.dumps(words))

asyncio.run(main())
`

export interface TtsResult {
  /** MP3. */
  audio: Buffer
  durationMs: number
  /** Timed from the start of the audio, written as in `text`. */
  words: CaptionWord[]
  voice: string
}

export interface TtsOptions extends RunOptions {
  /** Python that has edge-tts; EDGE_TTS_PYTHON, else python3. */
  python?: string
}

function speak(python: string, request: object, timeoutMs: number, signal?: AbortSignal): Promise<CaptionWord[]> {
  return new Promise((done, fail) => {
    // -I: nothing is imported from the current folder.
    const child = spawn(python, ['-I', '-c', SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    let reason: TtsErrorCode | null = null
    const stop = (code: TtsErrorCode) => { reason = code; child.kill('SIGKILL') }
    const abort = () => stop('aborted')
    const timer = setTimeout(() => stop('tts_timeout'), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { out += chunk })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { err = (err + chunk).slice(-4000) })
    child.stdin.on('error', () => {})
    child.on('error', (error) => { finish(); fail(new TtsError('tts_missing', error.message)) })
    child.on('close', (code) => {
      finish()
      if (reason) return fail(new TtsError(reason))
      if (code === 3) return fail(new TtsError('tts_missing', 'edge-tts is not installed for this Python'))
      const last = err.trim().split('\n').at(-1) ?? ''
      if (code !== 0) return fail(new TtsError(last.includes('NoAudioReceived') ? 'tts_no_audio' : 'tts_unavailable', last.slice(0, 200)))
      try {
        done(JSON.parse(out))
      } catch {
        fail(new TtsError('tts_unavailable', 'unreadable answer'))
      }
    })
    child.stdin.end(JSON.stringify(request))
  })
}

/** `ratePct` -50..100: how much faster (or slower) than normal. */
export async function tts(text: string, voice: string, ratePct = 0, options: TtsOptions = {}): Promise<TtsResult> {
  const line = text.replace(/\s+/g, ' ').trim()
  const id = TTS_VOICES[voice as keyof typeof TTS_VOICES] ?? voice
  if (!line || line.length > TTS_MAX_CHARS) throw new TtsError('tts_bad_input', 'the text is empty or too long')
  if (!/^[a-z]{2,3}-[A-Z]{2}-\w+Neural$/.test(id)) throw new TtsError('tts_bad_input', 'unknown voice')
  const rate = Math.round(Math.min(100, Math.max(-50, ratePct || 0)))
  const python = options.python || process.env.EDGE_TTS_PYTHON || 'python3'
  const timeoutMs = options.timeoutMs ?? Math.min(90_000, 20_000 + line.length * 40)

  const dir = await mkdtemp(join(tmpdir(), 'tts-'))
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        if (options.signal?.aborted) throw new TtsError('aborted')
        const out = join(dir, 'voice.mp3')
        const spoken = await speak(python, { text: line, voice: id, rate: `${rate >= 0 ? '+' : ''}${rate}%`, out }, timeoutMs, options.signal)
        const audio = await readFile(out).catch(() => Buffer.alloc(0))
        if (audio.length < 1000 || !spoken.length) throw new TtsError('tts_no_audio')
        const { durationMs } = await probe(out, { signal: options.signal, ffprobe: options.ffprobe })
        return { audio, durationMs, words: alignBoundaries(line, spoken), voice: id }
      } catch (error) {
        const final = !(error instanceof TtsError) || error.code === 'tts_missing' || error.code === 'aborted'
        if (final || attempt >= RETRY_MS.length) throw error
        await pause(RETRY_MS[attempt], options.signal ?? new AbortController().signal)
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
