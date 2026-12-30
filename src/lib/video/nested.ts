import { CAPTIONS } from './defaults'
import { assetIdOf, VIDEO_DOC_VERSION, type Component, type Media, type Tracks, type VideoDoc, type VideoRatio } from './doc'
import { docAssetIds } from './timeline'

/** The ground of what lies in a component: nothing, so what is under it shows. */
export const CLEAR = 'transparent'
const NO_CAPTIONS = { ...CAPTIONS, on: false, words: [] }

const made = new WeakMap<Component, Map<VideoRatio, VideoDoc>>()

/** What lies in a component as a project of its own. Always the same object for the same component, so what is worked out from it is kept. */
export function contentsDoc(media: Component, ratio: VideoRatio = '9:16'): VideoDoc {
  let byRatio = made.get(media)
  if (!byRatio) made.set(media, (byRatio = new Map()))
  let doc = byRatio.get(ratio)
  if (!doc) {
    const { clips, overlays, texts, audio } = media
    byRatio.set(ratio, (doc = { version: VIDEO_DOC_VERSION, ratio, background: CLEAR, clips, overlays, texts, audio, captions: NO_CAPTIONS }))
  }
  return doc
}

/** Whether a component says something, so the subtitles of its words go where it goes. */
export const speaks = (media: Component): boolean => media.volume > 0 && everyTracks(media).some(({ audio }) => audio.some((item) => item.role === 'voice'))

/** The components that lie directly in these tracks. */
export const componentsIn = (tracks: Pick<Tracks, 'clips' | 'overlays'>): Component[] =>
  [...tracks.clips, ...tracks.overlays].flatMap(({ media }) => (media.kind === 'group' ? [media] : []))

/** These tracks and those of every component in them, however deep. */
export const everyTracks = <T extends Pick<Tracks, 'clips' | 'overlays'>>(tracks: T): (T | Component)[] =>
  [tracks, ...componentsIn(tracks).flatMap((one) => everyTracks<Component>(one))]

/** Every stored file `media` shows or plays. */
export const mediaAssetIds = (media: Media): string[] => {
  const id = assetIdOf(media)
  return media.kind === 'group' ? docAssetIds(media) : id ? [id] : []
}

/** The photo or video that stands for `media`: itself, or the first one in a component. */
export function pictureOf(media: Media): Extract<Media, { assetId: string }> | undefined {
  if ('assetId' in media) return media
  if (media.kind !== 'group') return undefined
  for (const item of [...media.clips, ...media.overlays]) {
    const found = pictureOf(item.media)
    if (found) return found
  }
  return undefined
}
