import 'server-only'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import type { ChromaKey } from './doc'
import { VideoError } from './error'
import { ffmpeg, run, SAFE_INPUT, type Probe } from './ffmpeg'

/*
 * Takes the background away with U²-Net (the small model), on our own processor: no service, no credits. A photo comes
 * out see-through. A film can't be in the formats every browser plays, so its background is painted in one colour the
 * subject doesn't have, and the editor's green screen (`ChromaKey`) makes that colour see-through.
 */

/** A single photo may go to a larger U²-Net (`silueta.onnx`, 42 MB, not in the repository): it loses fewer parts of a product. */
const MODEL = (photo: boolean) => (photo && process.env.PHOTO_CUTOUT_MODEL?.trim()) || join(process.cwd(), 'assets/cutout/u2netp.onnx')
/** What the model looks at, in pixels; its answer is as large. */
const SIDE = 320
/** Pictures a second the model looks at; what lies between is blended from them. */
const LOOKS = 10
const FPS = 30
/** Less than this of the picture is not a subject. */
const LEAST_SHARE = 0.005
const MINUTES = 60_000

const SCRIPT = `
import json, sys
import numpy as np
import onnxruntime as ort
model, pictures, target, side, repeat, alone = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5]), sys.argv[6] == "1"
frames = np.memmap(pictures, np.uint8, "r").reshape(-1, side, side, 3)
options = ort.SessionOptions()
options.intra_op_num_threads = 2
# Without the arena it takes 360 MB instead of 600, for a quarter more time.
options.enable_cpu_mem_arena = False
options.log_severity_level = 3
net = ort.InferenceSession(model, options, providers=["CPUExecutionProvider"])
name, first = net.get_inputs()[0].name, net.get_outputs()[0].name
mean, spread = np.float32([0.485, 0.456, 0.406]), np.float32([0.229, 0.224, 0.225])
raw = np.zeros((len(frames), side, side), np.uint8)
sure = []
for at, frame in enumerate(frames):
    seen = net.run([first], {name: ((frame / np.float32(255) - mean) / spread).transpose(2, 0, 1)[None]})[0].reshape(side, side)
    raw[at] = (np.clip(seen, 0, 1) * 255 + 0.5).astype(np.uint8)
    sure.append(frame[seen > 0.8][::37])
    print("P", (at + 1) / len(frames), flush=True)

# What flickers from one look to the next is not the subject; then what is nearly sure is sure, on both sides.
def mask(at):
    near = [raw[at if alone else min(max(at + by, 0), len(raw) - 1)].astype(np.float32) for by in (-1, 0, 1)]
    return np.clip(((near[0] + 2 * near[1] + near[2]) / 1020 - 0.15) / 0.7, 0, 1)

share, now = 0.0, mask(0)
with open(target, "wb") as out:
    for at in range(len(raw)):
        after = mask(at + 1) if at + 1 < len(raw) else now
        share += float((now > 0.5).mean()) / len(raw)
        for step in range(repeat):
            out.write(((now + (after - now) * step / repeat) * 255 + 0.5).astype(np.uint8).tobytes())
        now = after

# The colour for the background: the one least like any colour of the subject.
sure = np.concatenate(sure).astype(np.float32) / 255
chroma = np.float32([[-0.1146, -0.3854, 0.5], [0.5, -0.4542, -0.0458]])
apart, color = 0.0, "#00ff00"
for one in ("#00ff00", "#0000ff", "#ff00ff", "#ff0000", "#00ffff", "#ffff00"):
    if not len(sure):
        break
    aim = chroma @ (np.float32([int(one[i:i + 2], 16) for i in (1, 3, 5)]) / 255)
    far = float(np.percentile(np.linalg.norm(sure @ chroma.T - aim, axis=1), 2))
    if far > apart + 0.02:
        apart, color = far, one
print(json.dumps({"share": share, "color": color, "apart": apart}))
`

interface Found { share: number; color: string; apart: number }

/** Masks for the 320 × 320 pictures in `pictures` (a film's, or `alone` ones), each `repeat` times, and what colour suits the subject. */
async function findSubject(pictures: string, masks: string, repeat: number, signal: AbortSignal, onProgress?: (fraction: number) => void, alone = false): Promise<Found> {
  let text = ''
  await run(process.env.WHISPER_PYTHON?.trim() || 'python3', ['-I', '-c', SCRIPT, MODEL(alone), pictures, masks, String(SIDE), String(repeat), alone ? '1' : '0'], {
    signal, timeoutMs: 20 * MINUTES,
    onStdout: (chunk) => {
      text = (text + chunk.toString()).slice(-400)
      const at = text.match(/P ([\d.e-]+)\n(?!.*P )/)
      if (at && onProgress) onProgress(Number(at[1]))
    },
  })
  const found = JSON.parse(text.trim().split('\n').at(-1)!) as Found
  if (found.share < LEAST_SHARE) throw new VideoError('no_subject')
  return found
}

/** See-through at the background's colour, whole from four fifths of the way to the nearest colour of the subject. */
export function keyFor({ color, apart }: Pick<Found, 'color' | 'apart'>): ChromaKey {
  const low = apart * 0.24
  const part = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
  return { color, similarity: part(low / 0.6), smooth: part((apart * 0.8 - low) / 0.5), spill: 0.8, shadow: 0 }
}

/** Ways to show the model one picture. A subject it has found whole is the same in most of them; one it lost a part of is not. */
const EDGE = 32
const maskOf = (mask: Buffer) => sharp(mask, { raw: { width: SIDE, height: SIDE, channels: 1 } })
const VIEWS: { show: (picture: sharp.Sharp) => sharp.Sharp; back: (mask: Buffer) => sharp.Sharp }[] = [
  { show: (picture) => picture, back: maskOf },
  { show: (picture) => picture.linear(1.5, -64), back: maskOf },
  // From further away.
  {
    show: (picture) => picture.resize(SIDE - 2 * EDGE, SIDE - 2 * EDGE).extend({ top: EDGE, bottom: EDGE, left: EDGE, right: EDGE, extendWith: 'copy' }),
    back: (mask) => maskOf(mask).extract({ left: EDGE, top: EDGE, width: SIDE - 2 * EDGE, height: SIDE - 2 * EDGE }).resize(SIDE, SIDE),
  },
  { show: (picture) => picture.flop(), back: (mask) => maskOf(mask).flop() },
]
const LEAST_AGREED = 0.95
/** So many of the views have to agree, the kept one included. */
const LEAST_VIEWS = 3

/** How much of two masks is the same subject, 0 to 1. */
export function agreement(one: Uint8Array, other: Uint8Array): number {
  let [both, either] = [0, 0]
  for (let at = 0; at < one.length; at++) {
    const [a, b] = [one[at] > 127, other[at] > 127]
    if (a && b) both++
    if (a || b) either++
  }
  return either ? both / either : 0
}

/** The first of the masks (one per view) that enough others agree with. */
async function agreed(masks: Buffer): Promise<Buffer> {
  const size = SIDE * SIDE
  const each = await Promise.all(VIEWS.map((view, at) => view.back(masks.subarray(at * size, (at + 1) * size)).extractChannel(0).raw().toBuffer()))
  const found = each.find((one) => each.filter((other) => agreement(one, other) >= LEAST_AGREED).length >= LEAST_VIEWS)
  if (!found) throw new VideoError('no_subject')
  return found
}

/** `source` without its background, as `out` (PNG). `whole` refuses a subject that may have lost a part. */
export async function cutPhoto(source: string, out: string, dir: string, signal: AbortSignal, { whole = false } = {}): Promise<void> {
  const picture = await sharp(source, { limitInputPixels: 120_000_000 }).rotate().resize(1920, 1920, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').ensureAlpha().png({ compressionLevel: 1 }).toBuffer()
  const { width, height } = await sharp(picture).metadata()
  const [seen, masks] = [join(dir, 'seen.rgb'), join(dir, 'masks.gray')]
  const small = await sharp(picture).flatten({ background: '#ffffff' }).resize(SIDE, SIDE, { fit: 'fill' }).removeAlpha().png().toBuffer()
  const rgb = (view: sharp.Sharp) => view.removeAlpha().raw().toBuffer()
  await writeFile(seen, whole ? Buffer.concat(await Promise.all(VIEWS.map((view) => rgb(view.show(sharp(small)))))) : await rgb(sharp(small)))
  await findSubject(seen, masks, 1, signal, undefined, whole)
  const found = whole ? await agreed(await readFile(masks)) : await readFile(masks)
  const mask = await sharp(await sharp({ create: { width: SIDE, height: SIDE, channels: 3, background: '#000000' } }).joinChannel(found, { raw: { width: SIDE, height: SIDE, channels: 1 } }).png().toBuffer())
    .resize(width, height, { fit: 'fill', kernel: 'cubic' }).png().toBuffer()
  await sharp(picture).composite([{ input: mask, blend: 'dest-in' }]).png({ compressionLevel: 9 }).toFile(out)
}

/** `startMs`..`endMs` of a film with its background in one colour, sound and all, as `out` (Matroska); the key that makes it see-through. */
export async function cutFilm(source: string, info: Probe, out: string, dir: string, { startMs, endMs }: { startMs: number; endMs: number }, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<ChromaKey> {
  const part = [...SAFE_INPUT, '-ss', String(startMs / 1000), '-t', String((endMs - startMs) / 1000), '-threads', '2', '-i', source]
  const [seen, masks] = [join(dir, 'seen.rgb'), join(dir, 'masks.gray')]
  await ffmpeg([...part, '-map', '0:v:0', '-vf', `fps=${LOOKS},scale=${SIDE}:${SIDE}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', seen], { signal })
  const found = await findSubject(seen, masks, FPS / LOOKS, signal, (done) => onProgress(done * 0.8))
  const color = `0x${found.color.slice(1)}`
  await ffmpeg([
    ...part, '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${SIDE}x${SIDE}`, '-r', String(FPS), '-i', masks,
    '-filter_complex', `[1:v]scale=${info.width}:${info.height}:flags=bicubic,format=gray[m];[0:v:0]fps=${FPS},format=yuv444p,split[v][b];[v][m]alphamerge[s];`
      + `[b]drawbox=c=${color}:t=fill:replace=1[k];[k][s]overlay=format=yuv444:eof_action=repeat,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv,format=yuv420p[o]`,
    '-map', '[o]', ...(info.hasAudio ? ['-map', '0:a:0', '-c:a', 'pcm_s16le'] : ['-an']),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-threads', '2', '-map_metadata', '-1', '-f', 'matroska', out,
  ], { signal, totalMs: endMs - startMs, timeoutMs: 20 * MINUTES, onProgress: (done) => onProgress(0.8 + done * 0.2) })
  return keyFor(found)
}
