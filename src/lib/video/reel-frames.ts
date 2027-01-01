import 'server-only'
import { createCanvas } from '@napi-rs/canvas'
import { isSuper, VIDEO_SIZES, type VideoDoc } from './doc'
import { drawFrame } from './engine/draw'
import { serverSources } from './engine/node/sources'
import { loadDocFonts } from './engine/server'

/** Big enough to judge a picture by, a quarter of the work of a real frame. */
const SHARE = 0.5

/** The reel as a viewer sees it at these moments, words and labels included. `files`: the picture of each asset, a still for film. */
export async function reelFrames(doc: VideoDoc, files: ReadonlyMap<string, string>, moments: readonly number[]): Promise<Buffer[]> {
  const full = VIDEO_SIZES[doc.ratio]
  const size = { width: full.width * SHARE, height: full.height * SHARE }
  // The film behind a frame is dim scenery, not what is judged.
  // Big words darken, tear or cover the picture on purpose: it is judged without them.
  const stills: VideoDoc = {
    ...doc,
    captions: { ...doc.captions, on: doc.captions.on && !isSuper(doc.captions.preset) },
    clips: doc.clips.map((clip) => ({
      ...clip,
      ...(clip.media.kind === 'video' && { media: { kind: 'image', assetId: clip.media.assetId } }),
      ...(clip.frame?.film && { frame: { ...clip.frame, film: undefined } }),
    })),
  }
  await loadDocFonts(stills)
  const stage = await serverSources(stills, Object.fromEntries([...files].map(([id, path]) => [id, { path, kind: 'image' as const, hasAudio: false }])), size)
  try {
    const canvas = createCanvas(size.width, size.height)
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D
    const frames: Buffer[] = []
    // Forwards in time: what the engine reads from is made for that.
    const order = moments.map((atMs, index) => ({ atMs, index })).sort((one, other) => one.atMs - other.atMs)
    for (const { atMs, index } of order) {
      await stage.advance(atMs)
      drawFrame(ctx, stills, atMs, stage.sources)
      frames[index] = await canvas.encode('jpeg', 88)
    }
    return frames
  } finally {
    stage.close()
  }
}
