/** Real renders with FFmpeg. Skipped where FFmpeg is not installed. Text needs the fonts from Google once. */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCanvas, type Canvas } from '@napi-rs/canvas'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { VIDEO_SIZES, type Transition, type VideoDoc } from '../../doc'
import type { RenderFile, RenderInput } from '../../render'
import { newOverlay, PLAIN_LOOK } from '../../defaults'
import { combine } from '../components'
import { drawFrame } from '../draw'
import { stillNeeds } from '../measure'
import { softBox } from '../soft'
import { clip, doc, text, textStyle, transform } from '../test-doc'
import { clipSpans, frameCount, frameTimeMs, projectDurationMs } from '../time'
import { loadDocFonts } from './fonts'
import { ffmpeg, probe } from './media'
import { measureLoudness } from './mix'
import { checkReelFile } from './reels'
import { renderVideo } from './render'
import { serverSources } from './sources'
import { detectScenes, focusPoint, makePoster, makeProxy, makeThumbnails, normalizeVideo, waveform } from './tools'

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version']); return true } catch { return false } })()
const KINDS: Transition[] = ['fade', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'pushLeft', 'pushUp', 'wipeLeft', 'wipeUp', 'zoom', 'circle', 'blur', 'spin', 'glitch']
const size = VIDEO_SIZES['9:16']

let dir = ''
let files: Record<string, RenderFile> = {}

async function picture(name: string, colors: [string, string]) {
  const canvas = createCanvas(900, 1200)
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, 900, 1200)
  gradient.addColorStop(0, colors[0])
  gradient.addColorStop(1, colors[1])
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 900, 1200)
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(600, 350, 180, 0, Math.PI * 2)
  ctx.fill()
  const path = join(dir, `${name}.png`)
  await writeFile(path, await canvas.encode('png'))
  return path
}

/** Every transition, a video, text with animation and captions. */
function project(): VideoDoc {
  const media = (i: number) => (i % 3 === 1
    ? { kind: 'video' as const, assetId: 'video', trimStartMs: 500, speed: 1.5, volume: 0.6 }
    : { kind: 'image' as const, assetId: i % 3 === 0 ? 'warm' : 'cool' })
  return doc({
    clips: [
      clip('c0', { media: media(0), durationMs: 1200, motion: 'zoomIn' }),
      ...KINDS.map((kind, i) => clip(`c${i + 1}`, {
        media: media(i + 1), durationMs: 1200, fit: i % 5 === 4 ? 'blur' : 'cover', motion: i % 2 ? 'panLeft' : 'none',
        transition: { kind, durationMs: 500 },
      })),
    ],
    texts: [text('t', { text: 'Kopi Senja, seduh pelan', startMs: 200, durationMs: 5000, enter: 'pop', exit: 'slideUp', transform: { ...transform, y: 0.25 } })],
    captions: {
      on: true, preset: 'karaoke', style: { ...textStyle, size: 0.06 }, highlight: '#FFD400', y: 0.78, wordsPerView: 3,
      words: ['Sore', 'enaknya', 'ngopi', 'di', 'Kopi', 'Senja'].map((word, i) => ({ text: word, startMs: 1000 + i * 400, endMs: 1350 + i * 400 })),
    },
    audio: [
      { id: 'v', role: 'voice', assetId: 'voice', startMs: 1000, durationMs: 2500, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false, voice: null },
      { id: 'm', role: 'music', assetId: 'music', startMs: 0, durationMs: 60_000, trimStartMs: 0, volume: 0.7, fadeInMs: 500, fadeOutMs: 800, duck: true, voice: null },
    ],
  })
}

/** RGBA of the render's frame `index`. */
async function decoded(video: string, index: number) {
  const { stdout } = await ffmpeg(['-v', 'error', '-i', `file:${video}`, '-vf', `select=eq(n\\,${index}),scale=in_color_matrix=bt709:out_range=full,format=rgba`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'])
  return stdout
}

function psnr(a: Uint8Array | Uint8ClampedArray, b: Uint8Array) {
  let sum = 0
  for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) sum += (a[i + c] - b[i + c]) ** 2
  return 10 * Math.log10((255 * 255) / (sum / ((a.length / 4) * 3) || 1e-9))
}

const input = (value: VideoDoc, over: Partial<RenderInput> = {}): RenderInput => ({
  doc: value, files, workDir: dir, outPath: join(dir, 'out.mp4'), coverPath: join(dir, 'cover.jpg'), coverAtMs: 1500,
  ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', onProgress: () => {}, signal: new AbortController().signal, ...over,
})

describe.skipIf(!hasFfmpeg)('server render', () => {
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'video-engine-test-'))
    const video = join(dir, 'video.mp4')
    const voice = join(dir, 'voice.wav')
    const music = join(dir, 'music.wav')
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video])
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=700:duration=2.5', voice])
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=180:duration=30', music])
    files = {
      warm: { path: await picture('warm', ['#8a3b12', '#f2b05e']), kind: 'image', hasAudio: false },
      cool: { path: await picture('cool', ['#0b3954', '#5bc0be']), kind: 'image', hasAudio: false },
      video: { path: video, kind: 'video', hasAudio: true },
      voice: { path: voice, kind: 'audio', hasAudio: true },
      music: { path: music, kind: 'audio', hasAudio: true },
    }
  }, 60_000)

  afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }) })

  it('renders a Reels file whose frames match drawFrame, mid-transition included', async () => {
    const value = project()
    const progress: number[] = []
    await renderVideo(input(value, { onProgress: (fraction) => progress.push(fraction) }))
    const out = join(dir, 'out.mp4')

    const check = await checkReelFile(out)
    expect(check.problems).toEqual([])
    expect([check.info.width, check.info.height, check.info.fps, check.info.sampleRate]).toEqual([1080, 1920, 30, 48000])
    expect(Math.abs(check.info.durationMs - (frameCount(value) * 1000) / 30)).toBeLessThan(80)
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    const loudness = await measureLoudness(out)
    expect(loudness.integrated).toBeGreaterThan(-15.5)
    expect(loudness.integrated).toBeLessThan(-12.5)
    expect(loudness.truePeak).toBeLessThan(0)
    expect(existsSync(join(dir, 'cover.jpg'))).toBe(true)

    // The same frames drawn again, as the preview draws them.
    await loadDocFonts(value)
    const stage = await serverSources(value, files, size)
    const canvas = createCanvas(size.width, size.height)
    const ctx = canvas.getContext('2d')
    const middles = clipSpans(value).slice(1).map((span) => Math.round(((span.startMs + span.transitionMs / 2) * 30) / 1000))
    const wanted = [15, 45, ...middles].sort((a, b) => a - b)
    const scores: Record<string, number> = {}
    try {
      for (let frame = 0; frame <= wanted.at(-1)!; frame++) {
        await stage.advance(frameTimeMs(frame))
        if (!wanted.includes(frame)) continue
        drawFrame(ctx as unknown as CanvasRenderingContext2D, value, frameTimeMs(frame), stage.sources)
        scores[`frame ${frame}`] = Math.round(psnr(ctx.getImageData(0, 0, size.width, size.height).data, await decoded(out, frame)) * 10) / 10
      }
    } finally {
      stage.close()
    }
    console.info('PSNR preview vs render (dB)', scores)
    expect(Object.keys(scores)).toHaveLength(wanted.length)
    for (const value of Object.values(scores)) expect(value).toBeGreaterThan(28)
  }, 240_000)

  it('renders the owner\'s edits as the preview draws them: keyframes, turns, layers, filters, backgrounds', async () => {
    const look = { filter: 'none' as const, brightness: 0, contrast: 0, saturation: 0 }
    const keyframes = [
      { atMs: 0, ease: 'inOut' as const, x: 0.3, y: 0.3, scale: 0.8, rotation: -20, opacity: 0.4 },
      { atMs: 1500, ease: 'linear' as const, x: 0.7, y: 0.55, scale: 1.3, rotation: 25, opacity: 1 },
    ]
    const value = doc({
      clips: [
        clip('a', { media: { kind: 'image', assetId: 'warm' }, durationMs: 1000, focus: { x: 0.8, y: 0.3 }, zoom: 1.6, flipX: true, look: { filter: 'vintage', brightness: 10, contrast: 20, saturation: -15 } }),
        clip('b', { media: { kind: 'image', assetId: 'cool' }, durationMs: 1000, look: { ...look, brightness: -45, blur: 40 } }),
        clip('c', { media: { kind: 'color', color: '#3b1d0f', to: '#c77d3a' }, durationMs: 1000 }),
        clip('d', { media: { kind: 'video', assetId: 'video', trimStartMs: 1000, speed: 1, volume: 0 }, durationMs: 1000, fit: 'contain', look: { ...look, filter: 'cinema' } }),
      ],
      overlays: [{
        id: 'o', media: { kind: 'image', assetId: 'cool' }, width: 0.45, height: 0.25, radius: 0.08, look: { ...look, filter: 'bw' },
        startMs: 200, durationMs: 3600, transform, keyframes, enter: 'fade', exit: 'none',
      }],
      texts: [text('k', {
        text: 'Seduh pelan', startMs: 0, durationMs: 4000, transform: { ...transform, y: 0.7, rotation: 12 }, keyframes,
        style: { ...textStyle, stroke: { color: '#000000', width: 0.12 }, box: { color: '#7a2e0e', opacity: 0.8, radius: 0.3 } },
      })],
    })
    const outPath = join(dir, 'edits.mp4')
    await renderVideo(input(value, { outPath }))

    await loadDocFonts(value)
    const stage = await serverSources(value, files, size)
    const canvas = createCanvas(size.width, size.height)
    const ctx = canvas.getContext('2d')
    const wanted = [12, 45, 75, 105]
    const scores: Record<string, number> = {}
    try {
      for (let frame = 0; frame <= wanted.at(-1)!; frame++) {
        await stage.advance(frameTimeMs(frame))
        if (!wanted.includes(frame)) continue
        drawFrame(ctx as unknown as CanvasRenderingContext2D, value, frameTimeMs(frame), stage.sources)
        scores[`frame ${frame}`] = Math.round(psnr(ctx.getImageData(0, 0, size.width, size.height).data, await decoded(outPath, frame)) * 10) / 10
      }
    } finally {
      stage.close()
    }
    console.info('PSNR preview vs render of the edits (dB)', scores)
    for (const score of Object.values(scores)) expect(score).toBeGreaterThan(28)
  }, 240_000)

  it('renders clips made one component as they were apart, picture and sound, and greys all of it under an adjustment layer', async () => {
    const video = (id: string, trimStartMs: number, over = {}) => clip(id, { media: { kind: 'video', assetId: 'video', trimStartMs, speed: 1.5, volume: 0.8 }, durationMs: 1200, ...over })
    const apart = doc({
      clips: [
        clip('a', { media: { kind: 'image', assetId: 'warm' }, durationMs: 1000 }),
        video('b', 500, { transition: { kind: 'slideLeft', durationMs: 400 } }),
        clip('c', { media: { kind: 'image', assetId: 'cool' }, durationMs: 1200, motion: 'zoomIn', transition: { kind: 'fade', durationMs: 400 } }),
        video('d', 0),
      ],
      texts: [text('t', { text: 'Seduh pelan', startMs: 1100, durationMs: 900, pinned: true })],
      audio: [{ id: 'v', role: 'voice', assetId: 'voice', startMs: 900, durationMs: 1500, trimStartMs: 200, volume: 1, fadeInMs: 100, fadeOutMs: 100, duck: false, voice: null }],
    })
    const whole = combine(apart, ['b', 'c', 't', 'v'], 'Isi', 'k')
    if (typeof whole === 'string') throw new Error(whole)
    const grey = { ...whole, overlays: [newOverlay({ kind: 'adjust' }, 0, 4000, { width: 1, height: 1, radius: 0, enter: 'none', exit: 'none', look: { ...PLAIN_LOOK, filter: 'bw' } })] }
    const paths = ['apart', 'whole', 'grey'].map((name) => join(dir, `${name}.mp4`))
    for (const [i, value] of [apart, whole, grey].entries()) await renderVideo(input(value, { outPath: paths[i], coverPath: join(dir, `cover-${i}.jpg`) }))
    expect(frameCount(whole)).toBe(frameCount(apart))
    const scores: Record<string, number> = {}
    for (const frame of [10, 26, 36, 56, 70, 90]) {
      const [before, after, plain] = await Promise.all(paths.map((path) => decoded(path, frame)))
      scores[`frame ${frame}`] = Math.round(psnr(before, after) * 10) / 10
      let most = 0
      for (let i = 0; i < plain.length; i += 404) most = Math.max(most, Math.abs(plain[i] - plain[i + 1]), Math.abs(plain[i] - plain[i + 2]))
      expect(most).toBeLessThan(12)
    }
    console.info('PSNR apart vs one component (dB)', scores)
    for (const score of Object.values(scores)) expect(score).toBeGreaterThan(36)
    const [before, after] = await Promise.all(paths.slice(0, 2).map((path) => measureLoudness(path)))
    expect(Math.abs(before.integrated - after.integrated)).toBeLessThan(0.3)
  }, 240_000)

  it('reads each video frame the shade is measured on at its own time', async () => {
    // One colour per second, in turn, so a frame from another time shows another colour.
    const colors = [['red', 255, 0, 0], ['lime', 0, 255, 0], ['blue', 0, 0, 255], ['white', 255, 255, 255], ['black', 0, 0, 0]] as const
    const path = join(dir, 'seconds.mp4')
    const boxes = colors.map(([name], i) => `drawbox=t=fill:color=${name}:enable='eq(mod(floor(t),5),${i})'`)
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=14', '-vf', boxes.join(','), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path])
    // Two stretches far apart in the file, so frames are read on within one and sought between them.
    const value = doc({
      clips: [500, 9500].map((trimStartMs, i) => clip(`c${i}`, { media: { kind: 'video', assetId: 'seconds', trimStartMs, speed: 1, volume: 0 }, durationMs: 4000 })),
      texts: [text('t', { startMs: 0, durationMs: 8000, style: { ...textStyle, box: softBox() } })],
    })
    const stage = await serverSources(value, { seconds: { path, kind: 'video', hasAudio: false } }, size)
    const ctx = createCanvas(1, 1).getContext('2d')
    try {
      const needs = stillNeeds(value)
      expect(needs.length).toBeGreaterThanOrEqual(8)
      for (const { assetId, sourceMs } of needs) {
        const still = stage.sources.still!(assetId, sourceMs)!
        ctx.drawImage(still.source as unknown as Canvas, 0, 0, 1, 1)
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
        const [name, ...rgb] = colors[Math.floor(sourceMs / 1000) % 5]
        const off = Math.max(...[r, g, b].map((part, i) => Math.abs(part - rgb[i])))
        expect({ sourceMs, name, off: off > 40 }).toEqual({ sourceMs, name, off: false })
      }
    } finally {
      stage.close()
    }
  }, 60_000)

  it('holds only the pictures on screen, both of them during a transition', async () => {
    const value = doc({
      clips: ['warm', 'cool', 'warm'].map((assetId, i) => clip(`c${i}`, {
        media: { kind: 'image', assetId }, durationMs: 2000, transition: i ? { kind: 'fade', durationMs: 500 } : undefined,
      })),
    })
    const stage = await serverSources(value, files, size)
    const held = () => ['warm', 'cool'].filter((id) => stage.sources.picture(id, null)?.source)
    try {
      const [, second] = clipSpans(value)
      const seen = []
      for (const atMs of [0, second.startMs + 100, second.startMs + 1000, projectDurationMs(value) + 500]) {
        await stage.advance(atMs)
        seen.push(held())
      }
      expect(seen).toEqual([['warm'], ['warm', 'cool'], ['cool'], ['warm']])
    } finally {
      stage.close()
    }
  }, 60_000)

  it('stops when cancelled and leaves no files', async () => {
    const controller = new AbortController()
    const outPath = join(dir, 'cancelled.mp4')
    const coverPath = join(dir, 'cancelled.jpg')
    const reason = new Error('dibatalkan')
    const run = renderVideo(input(project(), { outPath, coverPath, signal: controller.signal, onProgress: (f) => { if (f > 0.15) controller.abort(reason) } }))
    await expect(run).rejects.toBe(reason)
    expect([existsSync(outPath), existsSync(coverPath), existsSync(join(dir, 'mix.wav'))]).toEqual([false, false, false])
  }, 120_000)

  it('keeps going when a file is gone', async () => {
    const value = doc({ clips: [clip('a', { media: { kind: 'image', assetId: 'missing' }, durationMs: 3000 })] })
    const outPath = join(dir, 'missing.mp4')
    await renderVideo(input(value, { outPath, coverPath: join(dir, 'missing.jpg') }))
    expect((await probe(outPath)).durationMs).toBeGreaterThan(2900)
  }, 120_000)

  it('prepares uploads and timeline pictures', async () => {
    const video = files.video.path
    const normal = await normalizeVideo(video, join(dir, 'normal.mp4'))
    expect([normal.width, normal.height, normal.videoCodec, normal.audioCodec]).toEqual([720, 1280, 'h264', 'aac'])
    const proxy = await makeProxy(video, join(dir, 'proxy.mp4'))
    expect([proxy.width, proxy.height]).toEqual([540, 960])
    await makePoster(video, join(dir, 'poster.jpg'), 1000)
    expect((await readFile(join(dir, 'poster.jpg'))).length).toBeGreaterThan(1000)
    const strip = await makeThumbnails(video, join(dir, 'strip.jpg'), 8)
    expect((await probe(join(dir, 'strip.jpg'))).width).toBe(strip.width * 8)
    const peaks = await waveform(files.voice.path, 20)
    expect(peaks.length).toBeGreaterThanOrEqual(50)
    expect(Math.max(...peaks)).toBeGreaterThan(0.05)
    const cuts = join(dir, 'cuts.mp4')
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x240:d=1', '-f', 'lavfi', '-i', 'color=blue:s=320x240:d=1', '-filter_complex', '[0][1]concat=n=2:v=1', '-pix_fmt', 'yuv420p', cuts])
    expect(await detectScenes(cuts)).toEqual([1000])
    const focus = await focusPoint(files.warm.path)
    expect(focus.x).toBeGreaterThan(0.5)
    expect(focus.y).toBeLessThan(0.5)
  }, 120_000)
})
