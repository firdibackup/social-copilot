import type { VideoDoc } from '@/lib/video/doc'
import type { VideoMedia } from '@/lib/video/options'
import { sourceMs } from '@/lib/video/timeline'

/** How long the file or the component behind an item is, so its end can't be dragged past it. */
export function sourceLength(doc: VideoDoc, id: string, files: Readonly<Record<string, VideoMedia>>): number | undefined {
  const media = [...doc.clips, ...doc.overlays].find((one) => one.id === id)?.media
  const lengthOf = (assetId: string) => files[assetId]?.durationMs || undefined
  if (media) return sourceMs(media, lengthOf)
  const sound = doc.audio.find((one) => one.id === id)
  return sound && lengthOf(sound.assetId)
}
