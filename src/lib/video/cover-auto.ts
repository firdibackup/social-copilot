import 'server-only'
import { join } from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import type { AccountScope } from '../auth'
import type { BrandVisual } from '../brand'
import { getConnection } from '../connection'
import { brandTint } from '../template-brand'
import { BOOST_TEMPLATE } from '../template-pick'
import { draw, family, jpeg, loadFonts } from '../template-render'
import { cleanCoverWords, coverDoc, NUMBER_SETS, type CoverLook } from './cover-design'
import { currentCover, lastCoverSlug, saveCover } from './cover-store'
import type { VideoDoc } from './doc'
import { makePoster } from './engine/node/tools'
import { loadVideoAssets } from './media'
import type { CoverChoice, CoverPicture } from './options'
import { saveSigned, signVideoPaths } from './storage'

/** The cover drawn on the server, as the browser draws it; `file`: the picture of `look.photo` on the disk. */
export async function renderCover(look: Omit<CoverLook, 'photo'>, focus: CoverPicture['focus'], file: string): Promise<Buffer> {
  const image = await loadImage(file)
  const full: CoverLook = { ...look, photo: { id: 'foto', width: image.width, height: image.height, focus } }
  const ruler = createCanvas(1, 1).getContext('2d') as unknown as CanvasRenderingContext2D
  // Which letters it uses is known once it is laid out, and how large they may be once those are loaded.
  await loadFonts(coverDoc(full, ruler, family).pages[0])
  return jpeg(draw(coverDoc(full, ruler, family).pages[0], new Map([['foto', { image: image as unknown as CanvasImageSource, width: image.width, height: image.height }]])))
}

/** How the credit of a picture says it isn't the thing itself; the cover says so too. */
const ILLUSTRATION = /^(?:Ilustrasi|Illustration)\b[^.]*/

/** What a new Reels opens with: the first picture of the video, a film halfway its first clip. */
export function openingPicture(doc: VideoDoc): { picture: CoverPicture; film: boolean; sourceUrl: string; mark: string } | null {
  const clip = doc.clips.find(({ media }) => media.kind !== 'color')
  if (!clip || clip.media.kind === 'color') return null
  const atMs = clip.media.kind === 'video' ? Math.round(clip.media.trimStartMs + clip.durationMs * clip.media.speed / 2) : 0
  return { picture: { assetId: clip.media.assetId, atMs, focus: clip.focus }, film: clip.media.kind === 'video', sourceUrl: clip.sourceUrl, mark: ILLUSTRATION.exec(clip.credit)?.[0] ?? '' }
}

/** A set that asks for a number of its own, or for somebody's words, needs the owner. */
const needsOwner = (slug: string) => slug === 'kutipan-tokoh' || NUMBER_SETS.includes(slug)

/**
 * A first cover for a new Reels, drawn from what it already has: its opening title, its first picture and the source.
 * False when it has no picture to show. In a story of harm (`own` given) only the news' own photo may stand on it.
 */
export async function makeCover(scope: AccountScope, projectId: string, made: { doc: VideoDoc; title: string; source: string; kit: BrandVisual | null; own: string | null }, dir: string, signal: AbortSignal): Promise<boolean> {
  const opening = openingPicture(made.doc)
  if (!opening || (made.own !== null && opening.sourceUrl !== made.own)) return false
  // A second try of the reel never writes over what the owner made meanwhile.
  if ((await currentCover(scope, projectId))?.by === 'owner') return false
  const { files: [asset] } = await loadVideoAssets(scope.userId, [opening.picture.assetId])
  const url = asset?.storage_path && (await signVideoPaths([asset.storage_path])).get(asset.storage_path)
  if (!url) return false
  let file = join(dir, 'sampul-sumber')
  if (!(await saveSigned(url, file, signal))) return false
  if (opening.film) {
    const still = join(dir, 'sampul.jpg')
    await makePoster(file, still, opening.picture.atMs, { signal })
    file = still
  }
  const [last, connection] = await Promise.all([lastCoverSlug(scope), getConnection(scope.userId)])
  const tint = brandTint(made.kit?.colors ?? [])
  const choice: CoverChoice = {
    slug: last && !needsOwner(last) ? last : BOOST_TEMPLATE,
    words: cleanCoverWords({ title: made.title, support: [made.source, opening.mark].filter(Boolean).join(' · ') }), picture: opening.picture, brand: tint !== null,
  }
  const owner = { handle: connection?.username ?? '', brand: made.kit?.name ?? '' }
  signal.throwIfAborted()
  await saveCover(scope, projectId, choice, await renderCover({ slug: choice.slug, words: choice.words, owner, tint }, opening.picture.focus, file), 'auto')
  return true
}
