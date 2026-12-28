import type { VideoDoc } from '@/lib/video/doc'
import type { VideoMedia } from '@/lib/video/options'

/** How long the file behind an item is, so its end can't be dragged past it. */
export function sourceLength(doc: VideoDoc, id: string, files: Readonly<Record<string, VideoMedia>>): number | undefined {
  const media = [...doc.clips, ...doc.overlays].find((one) => one.id === id)?.media
  const assetId = media ? (media.kind === 'video' ? media.assetId : null) : doc.audio.find((one) => one.id === id)?.assetId
  return assetId ? files[assetId]?.durationMs || undefined : undefined
}
