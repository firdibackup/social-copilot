/**
 * Pictures and video frames on the server. Each clip or overlay with video gets one FFmpeg that hands out its
 * frames in order, already at the speed and size needed, so nothing is written to disk and little is held.
 */
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import type { Readable } from 'node:stream'
import { createCanvas, ImageData, loadImage, type Canvas } from '@napi-rs/canvas'
import { VIDEO_FPS, type Media, type VideoDoc } from '../../doc'
import { contentsDoc } from '../../nested'
import type { RenderFile } from '../../render'
import { prepareShades } from '../draw'
import { STILL_SIDE, stillNeeds } from '../measure'
import { scratchPool, type DrawSources, type Picture } from '../sources'
import { activeClips, clipMedia, clipSpans, isNested, isVisible, playItems, videoNeeds, type PlayItem } from '../time'
import { ffmpegPath, input, MediaError, probe, type Probe, type RunOptions, matrixOf, queueArgs, toolEnv } from './media'

export const serverScratchPool = () =>
  scratchPool((width, height) => {
    const canvas = createCanvas(width, height)
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'low'
    return { canvas: canvas as unknown as CanvasImageSource, ctx: ctx as unknown as CanvasRenderingContext2D }
  })

/** Frame `index` of a video is `trimStart + index / 30 × speed` into the source. */
export class FrameReader {
  private child: ChildProcessByStdio<null, Readable, Readable>
  private chunks: AsyncIterator<Buffer>
  private pending: Buffer
  private filled = 0
  private read = -1
  private shown = -2
  private ended = false
  private stderr = ''
  private canvas
  private ctx

  constructor(file: string, options: { ffmpeg?: string; trimStartMs: number; speed: number; width: number; height: number; matrix: 'bt709' | 'bt601'; queue: string[] }) {
    const { width, height, speed } = options
    const filters = [
      `setpts=(PTS-STARTPTS)/${speed}`,
      `fps=${VIDEO_FPS}`,
      `scale=${width}:${height}:in_color_matrix=${options.matrix}:flags=bilinear`,
      'format=rgba',
    ]
    this.child = spawn(options.ffmpeg ?? ffmpegPath(), [
      '-hide_banner', '-nostdin', '-v', 'error', '-threads', '1', '-ss', (options.trimStartMs / 1000).toFixed(3), ...input(file),
      '-an', '-sn', '-map', '0:v:0', '-vf', filters.join(','), ...options.queue, '-f', 'rawvideo', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'pipe'], env: toolEnv() })
    this.child.stderr.on('data', (chunk: Buffer) => { this.stderr = (this.stderr + chunk.toString()).slice(-2000) })
    this.child.on('error', (error) => { this.stderr += error.message })
    this.chunks = this.child.stdout[Symbol.asyncIterator]()
    this.pending = Buffer.alloc(width * height * 4)
    this.canvas = createCanvas(width, height)
    this.ctx = this.canvas.getContext('2d')
  }

  private frame: Buffer = Buffer.alloc(0)
  private rest: Buffer = Buffer.alloc(0)

  /** Reads the next whole frame into `frame`; false at the end of the source. */
  private async next(): Promise<boolean> {
    while (this.filled < this.pending.length) {
      if (!this.rest.length) {
        const { value, done } = await this.chunks.next()
        if (done) return false
        this.rest = value
      }
      const take = Math.min(this.rest.length, this.pending.length - this.filled)
      this.rest.copy(this.pending, this.filled, 0, take)
      this.rest = this.rest.subarray(take)
      this.filled += take
    }
    const spare = this.frame.length === this.pending.length ? this.frame : Buffer.alloc(this.pending.length)
    this.frame = this.pending
    this.pending = spare
    this.filled = 0
    this.read++
    return true
  }

  /** The picture at `index`, which may only go forward; the last frame holds past the end of the source. */
  async at(index: number): Promise<Picture> {
    while (!this.ended && this.read < index) {
      if (!(await this.next())) this.ended = true
    }
    if (this.read < 0) throw new MediaError('bad_media', this.stderr.trim().split('\n').at(-1) || 'no frames in the video')
    if (this.shown !== this.read) {
      const pixels = new Uint8ClampedArray(this.frame.buffer, this.frame.byteOffset, this.frame.length)
      this.ctx.putImageData(new ImageData(pixels, this.canvas.width, this.canvas.height), 0, 0)
      this.shown = this.read
    }
    return { image: this.canvas as unknown as CanvasImageSource, width: this.canvas.width, height: this.canvas.height }
  }

  close(): void {
    this.child.stdout.destroy()
    this.child.stderr.destroy()
    this.child.kill('SIGKILL')
  }
}

interface Box { width: number; height: number; grow: number; cover: boolean }

/** The canvas area each clip and overlay fills, which bounds the size its video needs to be decoded at. */
function boxes(doc: VideoDoc, W: number, H: number): Map<string, Box> {
  const map = new Map<string, Box>()
  for (const { clip } of clipSpans(doc)) {
    map.set(clip.id, { width: W, height: H, grow: Math.max(1, clip.zoom) * (clip.motion === 'none' ? 1 : 1.15), cover: clip.fit === 'cover' })
    // The film behind a frame fills the whole canvas and stands still.
    for (const { id } of clipMedia(clip).slice(1)) map.set(id, { width: W, height: H, grow: 1, cover: true })
  }
  for (const item of doc.overlays) {
    const grow = Math.max(item.transform.scale, ...item.keyframes.map((frame) => frame.scale ?? 1), 1)
    map.set(item.id, { width: item.width * W, height: item.height * H, grow, cover: true })
  }
  // A component is drawn as a whole frame, whatever its own size.
  for (const { id, media } of [...doc.clips, ...doc.overlays]) {
    if (media.kind === 'group') for (const [inner, box] of boxes(contentsDoc(media), W, H)) map.set(`${id}/${inner}`, box)
  }
  return map
}

const openImage = (assetId: string, path: string) =>
  loadImage(path).catch(() => { throw new MediaError('bad_media', `picture ${assetId}`) })

/** Stills of one file further apart than this are sought one by one. */
const STILL_GAP_MS = 3000

/** An item of a component may be asked for this long past its end, which is worked out from other times. */
const SLACK_MS = 2
const endOf = (item: PlayItem) => item.endMs + (isNested(item) ? SLACK_MS : 0)

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)

/**
 * The `DrawSources` of a server render. A file that is gone (not in `files`) gives no picture, so the background
 * shows in its place.
 */
export async function serverSources(doc: VideoDoc, files: Readonly<Record<string, RenderFile>>, size: { width: number; height: number }, options: RunOptions = {}) {
  const pool = serverScratchPool()
  // Only the pictures on screen are held: one takes 4 bytes a pixel, so a video of sixty photos would need 500 MB.
  const images = new Map<string, { image: CanvasImageSource | null; width: number; height: number }>()
  const probes = new Map<string, Probe>()
  /** Everything that plays over a stretch of time, each under its own id. */
  const items = new Map(playItems(doc).map((item) => [item.id, item]))
  for (const { media } of items.values()) {
    if (!('assetId' in media) || !files[media.assetId]) continue
    const { path } = files[media.assetId]
    if (media.kind === 'image' && !images.has(media.assetId)) {
      const { width, height } = await openImage(media.assetId, path)
      images.set(media.assetId, { image: null, width, height })
    }
    if (media.kind === 'video' && !probes.has(media.assetId)) {
      const info = await probe(path, options)
      if (!info.videoCodec || !info.width || !info.height) throw new MediaError('bad_media', `video ${media.assetId} has no picture`)
      probes.set(media.assetId, info)
    }
  }
  /** Loads the pictures among `shown` and lets go of the others. */
  const hold = async (shown: readonly Media[]) => {
    const wanted = new Set(shown.flatMap((media) => (media.kind === 'image' ? [media.assetId] : [])))
    for (const [id, found] of images) {
      if (!wanted.has(id)) found.image = null
      else found.image ??= (await openImage(id, files[id].path)) as unknown as CanvasImageSource
    }
  }
  const areas = boxes(doc, size.width, size.height)
  const queue = probes.size ? await queueArgs(options.ffmpeg ?? ffmpegPath()) : []
  const readers = new Map<string, { reader: FrameReader; endMs: number }>()
  const current = new Map<string, Picture>()
  const spans = clipSpans(doc)
  /** The pictures these clips and overlays show from `fromMs` to `toMs`. */
  const shownBy = (shown: readonly { id: string }[], fromMs: number, toMs = fromMs): Media[] => {
    const tops = new Set(shown.map(({ id }) => id))
    return [...items.values()].filter((item) => tops.has(item.top) && (!isNested(item) || (item.startMs - SLACK_MS <= toMs && endOf(item) >= fromMs))).map(({ media }) => media)
  }

  function open({ id, media }: PlayItem & { media: Extract<Media, { kind: 'video' }> }): FrameReader {
    const info = probes.get(media.assetId)!
    const area = areas.get(id)!
    const scale = Math.min(1, (area.cover ? Math.max : Math.min)(area.width / info.width, area.height / info.height) * area.grow)
    return new FrameReader(files[media.assetId].path, {
      ffmpeg: options.ffmpeg,
      queue,
      trimStartMs: media.trimStartMs,
      speed: media.speed,
      width: even(info.width * scale),
      height: even(info.height * scale),
      matrix: matrixOf(info),
    })
  }

  // The frames of videos the shade behind words is measured on, read once and kept small. Frames close together come
  // from one FFmpeg: reading on a few seconds costs less than starting it again for each.
  const stills = new Map<string, Picture>()
  let run: { assetId: string; fromMs: number; atMs: number; reader: FrameReader } | undefined
  for (const { assetId, sourceMs } of stillNeeds(doc).sort((a, b) => a.assetId.localeCompare(b.assetId) || a.sourceMs - b.sourceMs)) {
    const info = probes.get(assetId)
    if (!info) continue
    const atMs = Math.max(0, Math.min(sourceMs, info.durationMs - 100))
    if (run?.assetId !== assetId || atMs - run.atMs > STILL_GAP_MS) {
      run?.reader.close()
      const scale = Math.min(1, STILL_SIDE / Math.max(info.width, info.height))
      const reader = new FrameReader(files[assetId].path, {
        ffmpeg: options.ffmpeg,
        queue,
        trimStartMs: atMs,
        speed: 1,
        width: even(info.width * scale),
        height: even(info.height * scale),
        matrix: matrixOf(info),
      })
      run = { assetId, fromMs: atMs, atMs, reader }
    }
    run.atMs = atMs
    // A frame that can't be read leaves the shade over that clip at the strength its box says.
    await run.reader.at(Math.round(((atMs - run.fromMs) * VIDEO_FPS) / 1000)).then((picture) => {
      // The reader draws its next frame on the same canvas, so each still is a copy.
      const copy = createCanvas(picture.width, picture.height)
      copy.getContext('2d').drawImage(picture.image as unknown as Canvas, 0, 0)
      stills.set(`${assetId}@${sourceMs}`, { image: copy as unknown as CanvasImageSource, width: picture.width, height: picture.height })
    }, () => {})
  }
  run?.reader.close()

  const sources: DrawSources = {
    picture(assetId, sourceMs) {
      const found = sourceMs === null ? images.get(assetId) : current.get(`${assetId}@${sourceMs}`)
      return found ? { source: found.image, width: found.width, height: found.height } : null
    },
    still(assetId, sourceMs) {
      const found = stills.get(`${assetId}@${sourceMs}`)
      return found ? { source: found.image, width: found.width, height: found.height } : null
    },
    scratch: pool.get,
    begin: pool.begin,
  }

  // The shade behind words asks about clips before and after the one on screen, so each is measured now, while its pictures are held.
  const ctx = createCanvas(1, 1).getContext('2d') as unknown as CanvasRenderingContext2D
  for (const span of spans) {
    options.signal?.throwIfAborted()
    await hold(shownBy([span.clip, ...doc.overlays.filter((item) => item.startMs < span.endMs && item.startMs + item.durationMs > span.startMs)], span.startMs, span.endMs))
    prepareShades(ctx, doc, sources, span.index)
  }

  return {
    sources,
    /** Reads the pictures and video frames `drawFrame` needs at `atMs`. Times must not go back. */
    async advance(atMs: number): Promise<void> {
      current.clear()
      const clips = activeClips(spans, atMs)
      await hold(shownBy([...[clips?.previous, clips?.current].flatMap((span) => span?.clip ?? []), ...doc.overlays.filter((item) => isVisible(item, atMs))], atMs))
      for (const [id, entry] of readers) {
        if (atMs >= entry.endMs) {
          entry.reader.close()
          readers.delete(id)
        }
      }
      await Promise.all(videoNeeds(doc, atMs).map(async (need) => {
        const item = items.get(need.itemId)
        if (item?.media.kind !== 'video' || !probes.has(need.assetId)) return
        const { media } = item
        let entry = readers.get(need.itemId)
        if (!entry) {
          entry = { reader: open({ ...item, media }), endMs: endOf(item) }
          readers.set(need.itemId, entry)
        }
        // In a component its own time is not that of the video.
        const playedMs = isNested(item) ? Math.max(0, (need.sourceMs - media.trimStartMs) / media.speed) : need.localMs
        current.set(`${need.assetId}@${need.sourceMs}`, await entry.reader.at(Math.round((playedMs * VIDEO_FPS) / 1000)))
      }))
    },
    close(): void {
      for (const entry of readers.values()) entry.reader.close()
      readers.clear()
      images.clear()
      pool.clear()
    },
  }
}
