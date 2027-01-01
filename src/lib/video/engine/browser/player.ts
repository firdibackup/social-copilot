/**
 * The preview player. It draws with the same `drawFrame` as the server, on the same 30 fps grid. Sound comes from
 * WebAudio (voice, music, effects) and from the video elements (their own sound), with the levels of `../audio`.
 * The WebAudio clock leads; videos are nudged to follow it. All sound goes through one master level set to the
 * render's loudness. `destroy()` lets go of everything.
 */
import { VIDEO_FPS, VIDEO_SIZES, type Media, type VideoDoc } from '../../doc'
import { clamp } from '../anim'
import { audioSegments, gainAt, gainCurve, MONO_LEVEL, speechSpans, type AudioSegment, type Span } from '../audio'
import { drawFrame, prepareShades } from '../draw'
import { integratedLoudness, loudnessGain, mixDecoded, peakCurve, SAMPLE_RATE, segmentSource } from '../loudness'
import { STILL_SIDE, stillNeeds } from '../measure'
import { CLIP_MS } from '../scrim'
import { scratchPool, type DrawSources } from '../sources'
import { clipSpans, isNested, isVisible, playItems, projectDurationMs, sourceTimeMs, videoNeeds } from '../time'
import { changeVoice, repitch } from '../voice-fx'
import { loadDocFontsInBrowser } from './fonts'
import { warmShaders } from './warm'

/** Whether it does not play as its file is: its voice is changed, or the component it lies in runs at another speed. */
const isChanged = (segment: AudioSegment) => segment.role !== 'clip' && (segment.effect !== undefined || segment.speed !== 1)
/** Such a segment plays a sound of its own, kept in `decoded` under this name. */
const played = (segment: AudioSegment): AudioSegment => isChanged(segment)
  ? { ...segment, assetId: [segment.assetId, segment.effect, segment.trimStartMs, segment.durationMs, segment.speed].join('|'), trimStartMs: 0, speed: 1 }
  : segment
const channelsOf = (buffer: AudioBuffer) => Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))

export interface PlayerAsset {
  /** For videos the small proxy. Must allow cross-origin reads, or the canvas can't be exported. */
  url: string
  kind: 'image' | 'video' | 'audio'
}

export type PlayerState = 'loading' | 'paused' | 'playing'

export interface PlayerOptions {
  canvas: HTMLCanvasElement
  doc: VideoDoc
  assets: Record<string, PlayerAsset>
  /**
   * Canvas pixels per video pixel while playing; 0.5 draws 540 × 960 for a 9:16 video. A paused frame is always
   * drawn at full size, so it looks like the download, which is scaled down afterwards and not drawn small.
   */
  scale?: number
  onTime?(ms: number): void
  onState?(state: PlayerState): void
  onError?(assetId: string, message: string): void
}

/** How far ahead videos are opened and set to their first frame. */
const PRELOAD_MS = 3000
/**
 * A video this far from where it should be is jumped there; closer, its speed is nudged, at most 15%. A jump
 * means a seek and a short stall, so it is kept for real breaks, not for one late tick.
 */
const JUMP_SECONDS = 0.8
const NUDGE_SECONDS = 0.06
const WAIT_MS = 8000
/** Playing starts once what the next stretch is drawn with has come; the rest comes while it plays. */
const START_AHEAD_MS = 3000
/** It holds this far before something that has not come. */
const HOLD_AHEAD_MS = 100
/** Pictures asked for at once after those on screen. */
const AT_ONCE = 3
/** How long after the last change the pictures behind the words are measured ahead. */
const MEASURE_AFTER_MS = 500
/** How long after the last change to the sound its loudness is measured again. */
const LEVEL_AFTER_MS = 300

/** A picture or video frame that the frames from `from` to `to` are drawn or shaded with. */
interface Need { from: number; to: number; clip: number; key: string; load: () => Promise<void> }
interface VideoSlot { element: HTMLVideoElement; assetId: string; url: string }
interface ImageSlot { element: HTMLImageElement; url: string; ready: Promise<void> }
/** A video frame the shade behind words is measured on. */
interface StillSlot { url: string; ready: Promise<void>; canvas?: HTMLCanvasElement }
/** The element one video file's stills are read with, one after another. */
interface StillReader { element: HTMLVideoElement; url: string; queue: Promise<void> }

/** Every clip and overlay that plays a video file, with the time it is on screen. */
const videoItems = (doc: VideoDoc) =>
  playItems(doc).flatMap((item) => (item.media.kind === 'video' ? [{ ...item, media: item.media as Extract<Media, { kind: 'video' }> }] : []))

function waitFor(target: EventTarget, events: string[], ready: () => boolean): Promise<void> {
  if (ready()) return Promise.resolve()
  return new Promise((done) => {
    const finish = () => {
      clearTimeout(timer)
      for (const event of events) target.removeEventListener(event, check)
      target.removeEventListener('error', finish)
      done()
    }
    const check = () => { if (ready()) finish() }
    const timer = setTimeout(finish, WAIT_MS)
    for (const event of events) target.addEventListener(event, check)
    target.addEventListener('error', finish)
  })
}

export class VideoPlayer {
  private doc: VideoDoc
  private assets: Record<string, PlayerAsset>
  private segments: AudioSegment[] = []
  private speech: Span[] = []
  private videos = new Map<string, VideoSlot>()
  private images = new Map<string, ImageSlot>()
  private stills = new Map<string, StillSlot>()
  private readers = new Map<string, StillReader>()
  private fills = 0
  private needs: Need[] = []
  /** The keys of `needs` that have arrived or failed for good. */
  private settled = new Set<string>()
  private buffers = new Map<string, Promise<AudioBuffer | null>>()
  private decoded = new Map<string, AudioBuffer | null>()
  private current = new Map<string, HTMLVideoElement>()
  private pool = scratchPool((width, height) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'low'
    return { canvas, ctx }
  }, 12_000_000)
  private sources: DrawSources
  private audio: AudioContext | null = null
  private nodes: AudioScheduledSourceNode[] = []
  private master: GainNode | null = null
  /** A video element's sound, taken into WebAudio so it can be levelled with the rest. */
  private taps = new WeakMap<HTMLVideoElement, { source: MediaElementAudioSourceNode; gain: GainNode }>()
  private level = 1
  private levelKey = ''
  private levelTimer: ReturnType<typeof setTimeout> | undefined
  private ms = 0
  private startedAt = 0
  private startedMs = 0
  private drawn = -1
  private raf = 0
  private state: PlayerState = 'paused'
  private wanted = false
  private waiting = false
  private turn = 0
  private dead = false

  constructor(private options: PlayerOptions) {
    this.doc = options.doc
    this.assets = options.assets
    this.sources = {
      epoch: 0,
      scratch: this.pool.get,
      begin: this.pool.begin,
      still: (assetId, sourceMs) => {
        const canvas = this.stills.get(`${assetId}@${sourceMs}`)?.canvas
        return canvas ? { source: canvas, width: canvas.width, height: canvas.height } : null
      },
      picture: (assetId, sourceMs) => {
        if (sourceMs === null) {
          const image = this.images.get(assetId)?.element
          return image?.complete && image.naturalWidth ? { source: image, width: image.naturalWidth, height: image.naturalHeight } : null
        }
        const video = this.current.get(`${assetId}@${sourceMs}`)
        return video && video.readyState >= 2 ? { source: video, width: video.videoWidth, height: video.videoHeight } : null
      },
    }
    this.apply()
    warmShaders(this.doc)
    void this.seek(0)
  }

  get currentMs() { return this.ms }
  get durationMs() { return projectDurationMs(this.doc) }
  get playing() { return this.wanted }

  /** The doc changed in the editor. Playback carries on from the same time. */
  setDoc(doc: VideoDoc, assets = this.assets): void {
    this.doc = doc
    this.assets = assets
    this.apply()
    warmShaders(doc)
    if (this.wanted) void this.start(Math.min(this.ms, this.durationMs))
    else void this.seek(this.ms)
  }

  async seek(ms: number): Promise<void> {
    if (this.dead) return
    this.ms = clamp(ms, 0, this.durationMs)
    if (this.wanted) return this.start(this.ms)
    const turn = ++this.turn
    this.options.onTime?.(this.ms)
    await this.prepare(this.ms)
    if (turn !== this.turn || this.dead) return
    this.draw(this.ms)
  }

  /** Call from a click, or the browser may refuse to make sound. */
  play(): Promise<void> {
    this.wanted = true
    if (!this.audio) {
      this.audio = new AudioContext()
      this.master = new GainNode(this.audio, { gain: this.level })
      const limiter = new WaveShaperNode(this.audio, { curve: peakCurve() })
      this.master.connect(limiter).connect(this.audio.destination)
    }
    void this.audio.resume()
    return this.start(this.ms >= this.durationMs - 1000 / VIDEO_FPS ? 0 : this.ms)
  }

  pause(): void {
    const stopped = this.wanted
    this.wanted = false
    this.turn++
    this.stop()
    this.setState('paused')
    // The frame on screen was drawn at playback size.
    if (stopped) void this.seek(this.ms)
  }

  /** Draws exactly the frame the render makes at `ms`, then stays there. */
  async renderAt(ms: number): Promise<void> {
    this.pause()
    await this.seek(ms)
    const { clips } = this.near(this.gridMs(this.ms))
    await Promise.all(stillNeeds(this.doc, clips).map((need) => this.still(need.assetId, need.sourceMs)))
    this.redraw()
  }

  destroy(): void {
    this.dead = true
    clearTimeout(this.levelTimer)
    this.pause()
    for (const id of [...this.videos.keys()]) this.drop(id)
    for (const { element } of this.images.values()) element.src = ''
    this.images.clear()
    this.prune(new Set())
    this.buffers.clear()
    this.decoded.clear()
    this.current.clear()
    this.pool.clear()
    void this.audio?.close()
    this.audio = null
    this.master = null
  }

  /** How much the whole soundtrack is turned up or down to reach the render's loudness. */
  get soundLevel() { return this.level }

  /** Measures the soundtrack as the render would mix it, once the changes settle. */
  private measure(): void {
    const key = JSON.stringify([this.segments, this.speech, this.durationMs, this.segments.map((segment) => this.assets[segment.assetId]?.url)])
    if (key === this.levelKey) return
    this.levelKey = key
    clearTimeout(this.levelTimer)
    this.levelTimer = setTimeout(async () => {
      // The sound is fetched after what is on screen, which is what is being waited for.
      await this.onScreen()
      const { segments } = this
      await Promise.all(segments.map((segment) => this.sound(segment)))
      if (this.dead || key !== this.levelKey) return
      const now = segments.map(played)
      for (const id of this.decoded.keys()) if (id.includes('|') && !now.some((segment) => segment.assetId === id)) this.decoded.delete(id)
      const mix = mixDecoded(now, this.speech, (id) => {
        const buffer = this.decoded.get(id)
        return buffer ? channelsOf(buffer) : null
      }, this.durationMs)
      this.level = loudnessGain(integratedLoudness(mix))
      if (this.master) this.master.gain.value = this.level
    }, LEVEL_AFTER_MS)
  }

  private setState(state: PlayerState): void {
    if (state === this.state) return
    this.state = state
    this.options.onState?.(state)
  }

  /** Sizes the canvas for playing or for standing still. That clears it, so a frame must be drawn next. */
  private fit(): void {
    const { canvas, scale = 0.5 } = this.options
    const size = VIDEO_SIZES[this.doc.ratio]
    const factor = this.wanted ? scale : 1
    const width = Math.round(size.width * factor)
    const height = Math.round(size.height * factor)
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
  }

  private apply(): void {
    this.fit()
    this.segments = audioSegments(this.doc)
    this.speech = speechSpans(this.doc)
    this.drawn = -1
    loadDocFontsInBrowser(this.doc).then((fresh) => { if (fresh) this.redraw() }, () => this.options.onError?.('', 'font'))

    const used = new Set(playItems(this.doc).flatMap(({ media }) => (media.kind === 'image' ? [media.assetId] : [])))
    for (const [id, slot] of this.images) if (!used.has(id) || this.assets[id]?.url !== slot.url) { slot.element.src = ''; this.images.delete(id) }
    this.prune(new Set(stillNeeds(this.doc).map((need) => `${need.assetId}@${need.sourceMs}`)))
    this.needs = this.listNeeds()
    this.settled.clear()
    const items = new Map(videoItems(this.doc).map((item) => [item.id, item.media.assetId]))
    for (const [id, slot] of this.videos) if (items.get(id) !== slot.assetId || this.assets[slot.assetId]?.url !== slot.url) this.drop(id)
    this.measure()
    void this.fill()
  }

  /** The clips a frame at `ms` shows or is shaded by, and the pictures they need. */
  private near(ms: number): { clips: Set<number>; images: string[] } {
    const spans = clipSpans(this.doc)
    const total = this.durationMs
    const near = spans.filter((span, i) => ms >= span.startMs - CLIP_MS && ms <= (i === spans.length - 1 ? total : span.endMs) + CLIP_MS)
    const overlays = this.doc.overlays.filter((item) => isVisible(item, ms) || near.some((span) => item.startMs < span.endMs && item.startMs + item.durationMs > span.startMs))
    const tops = new Set([...near.map((span) => span.clip.id), ...overlays.map((item) => item.id)])
    // A component may hold a long stretch of video: only what it shows about now.
    const shown = playItems(this.doc).filter((item) => tops.has(item.top) && (!isNested(item) || (ms >= item.startMs - CLIP_MS && ms <= item.endMs + CLIP_MS)))
    return { clips: new Set(near.map((span) => span.index)), images: [...new Set(shown.flatMap(({ media }) => (media.kind === 'image' ? [media.assetId] : [])))] }
  }

  /**
   * Per clip, what its frames take: its pictures and those lying on it, and the video frames its shade is measured
   * on. All of a clip's are needed as soon as its shade starts to ease in, a little before the clip itself.
   */
  private listNeeds(): Need[] {
    const spans = clipSpans(this.doc)
    const total = this.durationMs
    const items = playItems(this.doc)
    return spans.flatMap((span, i) => {
      const end = i === spans.length - 1 ? Math.max(total, span.endMs) : span.endMs
      const when = { from: span.startMs - CLIP_MS, to: end + CLIP_MS, clip: span.index }
      const over = this.doc.overlays.filter((item) => item.startMs < end && item.startMs + item.durationMs > span.startMs)
      const tops = new Set([span.clip, ...over].map(({ id }) => id))
      const pictures = items.filter((item) => tops.has(item.top)).flatMap((item) => {
        const { media } = item
        if (media.kind !== 'image') return []
        const url = this.assets[media.assetId]?.url
        const own = isNested(item) ? { from: item.startMs - CLIP_MS, to: item.endMs + CLIP_MS } : {}
        return url ? [{ ...when, ...own, key: url, load: () => this.image(media.assetId) }] : []
      })
      const stills = stillNeeds(this.doc, new Set([span.index])).map(({ assetId, sourceMs }) => ({
        ...when, key: `${this.assets[assetId]?.url}@${sourceMs}`, load: () => this.still(assetId, sourceMs),
      }))
      return [...pictures, ...stills]
    })
  }

  private load(need: Need): Promise<void> {
    return need.load().then(() => { this.settled.add(need.key) })
  }

  /** Whether everything the frames from `from` to `to` take has come. */
  private loaded(from: number, to: number): boolean {
    return this.needs.every((need) => need.to < from || need.from > to || this.settled.has(need.key))
  }

  /** Settles once the pictures and video frames of the frame at the playhead have arrived or failed. */
  private onScreen(): Promise<unknown> {
    const at = this.gridMs(this.ms)
    const videos = videoNeeds(this.doc, at).map((need) => {
      const element = this.slot(need.itemId, need.assetId)?.element
      return element && waitFor(element, ['loadeddata', 'seeked', 'canplay'], () => !element.seeking && element.readyState >= 2)
    })
    return Promise.all([...this.near(at).images.map((id) => this.image(id)), ...videos])
  }

  /** The picture of `assetId`, asked for if it isn't yet; settles once it has arrived or failed. */
  private image(assetId: string): Promise<void> {
    const asset = this.assets[assetId]
    if (!asset || this.dead) return Promise.resolve()
    const known = this.images.get(assetId)
    if (known) return known.ready
    const element = new Image()
    element.crossOrigin = 'anonymous'
    element.src = asset.url
    const ready = element.decode().then(() => this.arrived(assetId), () => {
      // Also rejects when the picture is let go of, which is no error.
      if (this.images.get(assetId)?.element === element) this.options.onError?.(assetId, 'image')
    })
    this.images.set(assetId, { element, url: asset.url, ready })
    return ready
  }

  /** A picture came: the frame is painted again once all it shows is there. */
  private arrived(assetId: string): void {
    const { images } = this.near(this.gridMs(this.ms))
    if (images.includes(assetId) && images.every((id) => this.images.get(id)?.element.complete)) this.redraw()
  }

  /** A small copy of the video frame at `sourceMs`, for the shade to be measured on. */
  private still(assetId: string, sourceMs: number): Promise<void> {
    const url = this.assets[assetId]?.url
    if (!url || this.dead) return Promise.resolve()
    const key = `${assetId}@${sourceMs}`
    const known = this.stills.get(key)
    if (known?.url === url) return known.ready
    let reader = this.readers.get(assetId)
    if (reader?.url !== url) {
      const element = document.createElement('video')
      // Only what the seeks ask for, not the whole file over again.
      Object.assign(element, { crossOrigin: 'anonymous', playsInline: true, preload: 'metadata', muted: true, src: url })
      this.readers.set(assetId, (reader = { element, url, queue: Promise.resolve() }))
    }
    const { element } = reader
    const slot: StillSlot = { url, ready: Promise.resolve() }
    this.stills.set(key, slot)
    slot.ready = reader.queue = reader.queue.then(async () => {
      if (this.stills.get(key) !== slot) return
      await waitFor(element, ['loadedmetadata'], () => element.readyState >= 1)
      const end = Number.isFinite(element.duration) ? element.duration - 0.05 : Infinity
      const target = Math.max(0, Math.min(end, sourceMs / 1000 + 0.001))
      if (Math.abs(element.currentTime - target) > 0.002) element.currentTime = target
      await waitFor(element, ['seeked', 'loadeddata', 'canplay'], () => !element.seeking && element.readyState >= 2)
      if (this.stills.get(key) !== slot) return
      // A frame that did not come is asked for again another time.
      if (element.readyState < 2 || !element.videoWidth) { this.stills.delete(key); return }
      const scale = Math.min(1, STILL_SIDE / Math.max(element.videoWidth, element.videoHeight))
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(element.videoWidth * scale), height: Math.round(element.videoHeight * scale) })
      canvas.getContext('2d')!.drawImage(element, 0, 0, canvas.width, canvas.height)
      slot.canvas = canvas
      const { clips } = this.near(this.gridMs(this.ms))
      const here = stillNeeds(this.doc, clips)
      if (here.some((need) => `${need.assetId}@${need.sourceMs}` === key) && here.every((need) => this.stills.get(`${need.assetId}@${need.sourceMs}`)?.canvas)) this.redraw()
    })
    return slot.ready
  }

  /** Lets go of the stills not in `keep`, and of readers nothing needs any more. */
  private prune(keep: Set<string>): void {
    for (const key of this.stills.keys()) if (!keep.has(key)) this.stills.delete(key)
    const read = new Set([...keep].map((key) => key.slice(0, key.lastIndexOf('@'))))
    for (const [id, reader] of this.readers) {
      if (read.has(id)) continue
      reader.element.removeAttribute('src')
      reader.element.load()
      this.readers.delete(id)
    }
  }

  private measureShades(index?: number): void {
    const ctx = this.options.canvas.getContext('2d')
    if (ctx) prepareShades(ctx, this.doc, this.sources, index)
  }

  /**
   * Fetches what the frame on screen does not need: first it has the connection to itself, then the other pictures
   * and video stills come in the order they play, and the pictures are measured ahead of playing.
   */
  private async fill(): Promise<void> {
    const turn = ++this.fills
    const stale = () => this.dead || turn !== this.fills
    await this.onScreen()
    if (stale()) return
    // Soonest from the playhead first; what lies behind it last.
    const queue = [...this.needs].sort((a, b) => Number(a.to < this.ms) - Number(b.to < this.ms) || a.from - b.from)
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (!stale() && queue.length) {
        const need = queue.shift()!
        await this.load(need)
        // While playing, a clip is measured as soon as it can be, not when it comes on screen.
        if (this.wanted && !stale()) this.measureShades(need.clip)
      }
    }))
    if (stale()) return
    await new Promise((done) => setTimeout(done, MEASURE_AFTER_MS))
    // One clip at a time, so the page stays responsive; playing measures what is left itself.
    for (const span of clipSpans(this.doc)) {
      if (stale() || this.wanted) return
      this.measureShades(span.index)
      await new Promise((done) => setTimeout(done))
    }
  }

  /** Something arrived (a font, a picture): paint the current frame again. */
  private redraw(): void {
    if (this.dead) return
    this.sources.epoch = (this.sources.epoch ?? 0) + 1
    this.drawn = -1
    if (!this.wanted) this.draw(this.ms)
  }

  private buffer(assetId: string): Promise<AudioBuffer | null> {
    let pending = this.buffers.get(assetId)
    if (!pending) {
      const url = this.assets[assetId]?.url
      pending = !url ? Promise.resolve(null) : fetch(url)
        .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.arrayBuffer() })
        // An offline context decodes without asking for permission to play.
        .then((data) => new OfflineAudioContext(2, 1, 48_000).decodeAudioData(data))
        .catch(() => {
          // A video without a sound track can't be decoded and is simply quiet.
          if (this.assets[assetId]?.kind === 'video') return null
          this.buffers.delete(assetId)
          this.options.onError?.(assetId, 'audio')
          return null
        })
      this.buffers.set(assetId, pending)
    }
    return pending.then((buffer) => { this.decoded.set(assetId, buffer); return buffer })
  }

  /** What a segment plays, read and with its voice changed. */
  private async sound(segment: AudioSegment): Promise<void> {
    const buffer = await this.buffer(segment.assetId)
    const { assetId } = played(segment)
    if (!isChanged(segment) || !buffer || this.decoded.has(assetId) || this.dead) return
    const source = segmentSource(channelsOf(buffer), segment)
    // Read faster or slower it also sounds higher or lower, which the render does not.
    const level = segment.speed === 1 ? source : repitch(source, -12 * Math.log2(segment.speed))
    // Takes about 25 ms for every second of sound, on the page's own thread: fine for sentences.
    const samples = segment.effect ? changeVoice(level, segment.effect) : level
    if (!samples.length) return
    const changed = new AudioBuffer({ length: samples.length / 2, numberOfChannels: 2, sampleRate: SAMPLE_RATE })
    for (const channel of [0, 1]) changed.copyToChannel(samples.filter((_, i) => i % 2 === channel), channel)
    this.decoded.set(assetId, changed)
  }

  private slot(id: string, assetId: string): VideoSlot | null {
    const existing = this.videos.get(id)
    if (existing) return existing
    const url = this.assets[assetId]?.url
    if (!url) return null
    const element = document.createElement('video')
    Object.assign(element, { crossOrigin: 'anonymous', playsInline: true, preload: 'auto', muted: true })
    element.addEventListener('error', () => this.options.onError?.(assetId, 'video'), { once: true })
    element.addEventListener('seeked', () => { if (!this.wanted && !this.dead) { this.drawn = -1; this.draw(this.ms) } })
    element.src = url
    const slot = { element, assetId, url }
    this.videos.set(id, slot)
    return slot
  }

  private drop(id: string): void {
    const slot = this.videos.get(id)
    if (!slot) return
    slot.element.pause()
    const tap = this.taps.get(slot.element)
    tap?.source.disconnect()
    tap?.gain.disconnect()
    slot.element.removeAttribute('src')
    slot.element.load()
    this.videos.delete(id)
  }

  /** Keeps the videos on screen now and soon; lets go of the rest. */
  private manage(ms: number): void {
    const keep = new Set<string>()
    for (const item of videoItems(this.doc)) {
      if (item.endMs <= ms - 200 || item.startMs > ms + PRELOAD_MS) continue
      keep.add(item.id)
      const known = this.videos.has(item.id)
      const slot = this.slot(item.id, item.media.assetId)
      if (slot && !known && item.startMs > ms) slot.element.currentTime = item.media.trimStartMs / 1000
    }
    for (const id of this.videos.keys()) if (!keep.has(id)) this.drop(id)
  }

  /** Puts every video on screen at `ms` on its frame and waits for the pictures it needs and the fonts. */
  private async prepare(ms: number): Promise<void> {
    this.manage(ms)
    const at = this.gridMs(ms)
    const near = this.near(at)
    const waits: Promise<unknown>[] = [loadDocFontsInBrowser(this.doc).catch(() => {}), ...near.images.map((id) => this.image(id))]
    for (const need of videoNeeds(this.doc, at)) {
      const slot = this.slot(need.itemId, need.assetId)
      if (!slot) continue
      const { element } = slot
      waits.push(waitFor(element, ['loadedmetadata'], () => element.readyState >= 1).then(() => {
        const end = Number.isFinite(element.duration) ? element.duration - 0.02 : Infinity
        // Half a frame in, so rounding can't show the frame before.
        const target = Math.min(end, need.sourceMs / 1000 + 0.001)
        if (Math.abs(element.currentTime - target) > 0.002) element.currentTime = target
        return waitFor(element, ['seeked', 'loadeddata', 'canplay'], () => !element.seeking && element.readyState >= 2)
      }))
    }
    await Promise.all(waits)
    // Read after the frame's own pictures, and not waited for: the frame is painted again when they are here.
    for (const need of stillNeeds(this.doc, near.clips)) void this.still(need.assetId, need.sourceMs)
  }

  private gridMs(ms: number): number {
    const last = Math.max(0, Math.round((this.durationMs * VIDEO_FPS) / 1000) - 1)
    return (clamp(Math.floor((ms * VIDEO_FPS) / 1000 + 1e-6), 0, last) * 1000) / VIDEO_FPS
  }

  private draw(ms: number): void {
    const at = this.gridMs(ms)
    this.current.clear()
    for (const need of videoNeeds(this.doc, at)) {
      const element = this.videos.get(need.itemId)?.element
      if (element) this.current.set(`${need.assetId}@${need.sourceMs}`, element)
    }
    this.fit()
    const ctx = this.options.canvas.getContext('2d')
    if (!ctx) return
    drawFrame(ctx, this.doc, at, this.sources)
    this.drawn = at
  }

  private async start(fromMs: number): Promise<void> {
    const turn = ++this.turn
    this.stop()
    this.ms = fromMs
    this.setState('loading')
    const stale = () => turn !== this.turn || !this.wanted || this.dead || !this.audio
    // The frame it starts from comes first and is shown while the rest loads.
    await this.prepare(fromMs)
    if (stale()) return
    this.draw(fromMs)
    void this.fill()
    // All the sound, so none of it is left out, and the pictures of the first stretch. `tick` holds for the rest.
    const sounds = this.segments.filter((segment) => segment.role !== 'clip').map((segment) => this.sound(segment))
    const first = this.needs.filter((need) => need.to >= fromMs && need.from <= fromMs + START_AHEAD_MS).map((need) => this.load(need))
    await Promise.all([...first, ...sounds])
    if (turn !== this.turn || !this.wanted || this.dead || !this.audio) return
    this.measureShades()
    this.startedAt = this.audio.currentTime + 0.05
    this.startedMs = fromMs
    // May be suspended from waiting on a video.
    void this.audio.resume()
    this.schedule(fromMs)
    this.setState('playing')
    this.tick()
  }

  /** Voice, music and effects, with their fades and ducking, from `fromMs` on. */
  private schedule(fromMs: number): void {
    const audio = this.audio!
    const when = (ms: number) => this.startedAt + Math.max(0, ms - this.startedMs) / 1000
    for (const segment of this.segments.map(played)) {
      if (segment.role === 'clip') continue
      const buffer = this.decoded.get(segment.assetId)
      const end = segment.startMs + segment.durationMs
      if (!buffer || end <= fromMs) continue
      const skipped = Math.max(0, fromMs - segment.startMs)
      const offset = (segment.trimStartMs + skipped) / 1000
      if (offset >= buffer.duration) continue
      const source = new AudioBufferSourceNode(audio, { buffer })
      const mono = buffer.numberOfChannels === 1 ? MONO_LEVEL : 1
      const gain = new GainNode(audio, { gain: gainAt(segment, this.speech, Math.max(fromMs, segment.startMs)) * mono })
      for (const point of gainCurve(segment, this.speech)) {
        if (point.atMs >= fromMs) gain.gain.linearRampToValueAtTime(point.gain * mono, when(point.atMs))
      }
      source.connect(gain).connect(this.master!)
      source.start(when(segment.startMs), offset, (segment.durationMs - skipped) / 1000)
      this.nodes.push(source)
    }
  }

  private stop(): void {
    cancelAnimationFrame(this.raf)
    for (const node of this.nodes) { node.stop(); node.disconnect() }
    this.nodes = []
    for (const { element } of this.videos.values()) element.pause()
    this.waiting = false
  }

  /**
   * Starts, follows and mutes the video elements so they match the clock. False, with all of them paused, while
   * one that is on screen has nothing to show yet, or `loaded` is not.
   */
  private follow(ms: number, loaded: boolean): boolean {
    const on = videoItems(this.doc).flatMap((item) => {
      const element = ms >= item.startMs && ms < item.endMs ? this.videos.get(item.id)?.element : undefined
      return element ? [{ item, element }] : []
    })
    // A broken file never becomes ready and must not stop playback.
    const ready = loaded && on.every(({ element }) => element.readyState >= 2 || element.error !== null)
    const playing = new Set(ready ? on.map(({ element }) => element) : [])
    for (const { element } of this.videos.values()) if (!playing.has(element) && !element.paused) element.pause()
    if (!ready) return false
    for (const { item, element } of on) {
      const segment = this.segments.find((entry) => entry.id === item.id && entry.role === 'clip')
      const volume = segment ? gainAt(segment, this.speech, ms) : 0
      element.muted = volume === 0
      if (volume > 0) this.setVolume(element, item.media.assetId, volume)
      const target = sourceTimeMs(item.media, ms - item.startMs) / 1000
      // Past the end of the file its last frame stays.
      if (Number.isFinite(element.duration) && target >= element.duration - 0.05) { element.pause(); continue }
      const drift = element.currentTime - target
      const rate = clamp(item.media.speed, 0.0625, 16)
      if (Math.abs(drift) > JUMP_SECONDS && !element.seeking) element.currentTime = target
      element.playbackRate = Math.abs(drift) > NUDGE_SECONDS ? rate * (1 - clamp(drift / 2, -0.15, 0.15)) : rate
      if (element.paused && !element.seeking) {
        // Without a recent click a browser only lets a muted video play.
        element.play().catch(() => { element.muted = true; void element.play().catch(() => {}) })
      }
    }
    return true
  }

  private setVolume(element: HTMLVideoElement, assetId: string, volume: number): void {
    if (!this.audio || !this.master) return
    let tap = this.taps.get(element)
    if (!tap) {
      const source = new MediaElementAudioSourceNode(this.audio, { mediaElement: element })
      const gain = new GainNode(this.audio)
      source.connect(gain).connect(this.master)
      tap = { source, gain }
      this.taps.set(element, tap)
    }
    tap.gain.gain.value = volume * (this.decoded.get(assetId)?.numberOfChannels === 1 ? MONO_LEVEL : 1)
  }

  private tick = (): void => {
    if (!this.wanted || this.dead || !this.audio) return
    const ms = this.startedMs + Math.max(0, this.audio.currentTime - this.startedAt) * 1000
    if (ms >= this.durationMs) {
      this.pause()
      this.ms = this.durationMs
      this.options.onTime?.(this.ms)
      this.draw(this.ms)
      return
    }
    this.ms = ms
    this.manage(ms)
    // After running out it waits for a whole stretch again, so it does not stop again straight away.
    const ready = this.follow(ms, this.loaded(ms, ms + (this.waiting ? START_AHEAD_MS : HOLD_AHEAD_MS)))
    // A video or picture that has not come holds the clock, so sound and picture stay together.
    if (!ready && !this.waiting) {
      this.waiting = true
      void this.audio.suspend()
      this.setState('loading')
    } else if (ready && this.waiting) {
      this.waiting = false
      void this.audio.resume()
      this.setState('playing')
    }
    if (ready && this.gridMs(ms) !== this.drawn) this.draw(ms)
    this.options.onTime?.(ms)
    this.raf = requestAnimationFrame(this.tick)
  }
}
