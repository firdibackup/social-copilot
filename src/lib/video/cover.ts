import { isCreditOf } from './defaults'
import { isSuper, type TextItem, type VideoDoc } from './doc'
import { contentsDoc } from './nested'
import { clipSpans } from './engine'
import { animMs } from './engine/anim'
import { frameAtOrAfter } from './engine/arrange'
import { superPages } from './engine/supers'
import type { CoverPicture } from './options'

/** The texts on screen, without the credits in the corner. */
export function headlines(doc: VideoDoc): TextItem[] {
  const credits = doc.clips.map((clip) => clip.credit)
  return doc.texts.filter((item) => item.text.trim() && !credits.some((credit) => isCreditOf(item.text, credit)))
}

/**
 * Where the cover starts out: in a text style the moment its opening words are all there; else the first headline once it stands, and a card once all of it is there. The very first
 * frame has neither yet.
 */
export function coverAt(doc: VideoDoc): number {
  if (doc.captions.on && isSuper(doc.captions.preset)) {
    const [page] = superPages(doc.captions)
    if (page) return frameAtOrAfter((page.words.at(-1)!.startMs + page.endMs) / 2)
  }
  const texts = headlines(doc).sort((a, b) => a.startMs - b.startMs)
  const first = texts[0]
  if (!first) return 0
  if (!first.card) return frameAtOrAfter(first.startMs + Math.min(1000, first.durationMs / 2))
  const endMs = clipSpans(doc).find((span) => span.endMs > first.startMs)?.endMs ?? first.startMs + first.durationMs
  const last = texts.findLast((item) => item.card && item.startMs < endMs)!
  // A card's texts leave again at its end, each in its own time.
  return frameAtOrAfter(Math.min(last.startMs + (last.enterMs ?? animMs(last.durationMs)) + 100, last.startMs + last.durationMs / 2))
}

/** How the credit of a picture says it isn't the thing itself; the cover says so too. */
const ILLUSTRATION = /^(?:Ilustrasi|Illustration)\b[^.]*/

/** What a video opens with: the first picture of the video, a film halfway its first clip. */
export function openingPicture(doc: VideoDoc): { picture: CoverPicture; film: boolean; sourceUrl: string; mark: string } | null {
  const clip = doc.clips.find(({ media }) => media.kind !== 'color')
  if (clip?.media.kind === 'group') return openingPicture(contentsDoc(clip.media))
  if (!clip || !('assetId' in clip.media)) return null
  const atMs = clip.media.kind === 'video' ? Math.round(clip.media.trimStartMs + clip.durationMs * clip.media.speed / 2) : 0
  return { picture: { assetId: clip.media.assetId, atMs, focus: clip.focus }, film: clip.media.kind === 'video', sourceUrl: clip.sourceUrl, mark: ILLUSTRATION.exec(clip.credit)?.[0] ?? '' }
}
