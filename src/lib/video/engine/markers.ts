import { VIDEO_FPS, type VideoDoc } from '../doc'
import { DOC_LIMITS } from '../validate'

/** Puts a marker at this moment, or takes away the one that is there. `added` is null when the video is full of them. */
export function toggleMarker(doc: VideoDoc, atMs: number): { doc: VideoDoc; added: boolean | null } {
  const markers = doc.markers ?? []
  const at = Math.max(0, Math.round(atMs))
  const there = markers.find((ms) => Math.abs(ms - at) < 1000 / VIDEO_FPS)
  if (there !== undefined) return { doc: { ...doc, markers: markers.filter((ms) => ms !== there) }, added: false }
  if (markers.length >= DOC_LIMITS.markers) return { doc, added: null }
  return { doc: { ...doc, markers: [...markers, at].sort((a, b) => a - b) }, added: true }
}
