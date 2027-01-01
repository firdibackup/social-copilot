import type { VideoDoc } from './doc'

/*
 * What the engine (src/lib/video/engine) offers and gets. Types only.
 *   engine/draw.ts   drawFrame   pure, for the browser canvas and @napi-rs/canvas
 *   engine/server.ts renderVideo Node only, called by src/worker/video.ts
 * The length and the place of each clip come from timeline.ts, on both sides.
 */

/** One picture ready to draw: an <img>, <video>, ImageBitmap or @napi-rs/canvas Image. */
export interface FramePicture { source: unknown; width: number; height: number }

export interface FrameSources {
  /** `sourceMs` is the moment inside the file for a video, null for a photo. Null result = not loaded: draw the background. */
  picture(assetId: string, sourceMs: number | null): FramePicture | null
}

export type DrawFrame<Context = CanvasRenderingContext2D> = (ctx: Context, doc: VideoDoc, atMs: number, sources: FrameSources) => void

/** A file of the document on the render machine: normalised H.264 up to 1080p 30 fps, JPEG, or MP3/M4A. */
export interface RenderFile { path: string; kind: 'image' | 'video' | 'audio'; hasAudio: boolean }

export interface RenderInput {
  doc: VideoDoc
  /** By assetId. A file that is gone is missing here; the render goes on with the background in its place. */
  files: Readonly<Record<string, RenderFile>>
  /** An empty folder for this render only; the caller deletes it. */
  workDir: string
  /** MP4, H.264 yuv420p 30 fps, AAC 48 kHz, faststart: what Instagram Reels takes. */
  outPath: string
  /** The cover picture (JPEG) and the moment it is taken from. */
  coverPath: string
  coverAtMs: number
  ffmpeg: string
  ffprobe: string
  /** 0..1, at most a few times a second. */
  onProgress: (fraction: number) => void
  /** Aborted = stop at once, end every child process, throw signal.reason. */
  signal: AbortSignal
}

export type RenderVideo = (input: RenderInput) => Promise<void>
