import 'server-only'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import jsQR from 'jsqr'
import sharp from 'sharp'
import { ffmpegPath, run, SAFE_INPUT } from './ffmpeg'

const SIDE = 1400
/** As much of a film as a reel can use, a frame every other second. */
const FRAMES = 10

async function readable(path: string): Promise<boolean> {
  const { data, info } = await sharp(path).rotate().resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return Boolean(jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data)
}

/** Whether a phone could scan a QR code in this picture or film: a viewer would pay, or open, whatever it says. */
export async function hasQr(path: string, kind: 'image' | 'video', signal: AbortSignal): Promise<boolean> {
  if (kind === 'image') return readable(path)
  const dir = await mkdtemp(`${path}-qr-`)
  try {
    await run(ffmpegPath(), ['-v', 'error', ...SAFE_INPUT, '-threads', '2', '-i', path, '-vf', `select='isnan(prev_selected_t)+gte(t-prev_selected_t,2)',scale=${SIDE}:${SIDE}:force_original_aspect_ratio=decrease`, '-fps_mode', 'passthrough', '-frames:v', String(FRAMES), join(dir, '%d.jpg')], { signal, timeoutMs: 60_000 })
    for (const frame of await readdir(dir)) if (await readable(join(dir, frame))) return true
    return false
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
