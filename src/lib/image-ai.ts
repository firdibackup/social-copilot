import 'server-only'
import { aiErrorMessage, readJson } from './ai'
import { loadSlidePhotos, type SlidePhoto } from './assets'
import { loadAttachment } from './attachments'
import { postColors } from './brand-presets'
import { getBrandVisual, loadReferenceImage, VISUAL_BODY_BUDGET, type BrandVisual } from './brand'
import { getConnectedAccountId, getConnection } from './connection'
import type { ColorRole, ReferenceLabel, SlideRole } from './brand-options'
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT, styleForBrand, templateStyleForBrand, type LayoutRole } from './design-styles'
import { describeError } from './errors'
import { HEADLINE_MAX_LENGTH, IMAGE_FORMATS, MAX_SLIDE_PRODUCTS, PICTURE_REFUSED, type ImageFormat, type ImageInput, type SlideDesign } from './image-options'
import { chatCompletion, generateImage, RouterApiError, type ImageRequest } from './nine-router'
import { editedPhoto } from './photo-edit'
import { KEY_HEX, photoKey, placePhotos, type PhotoKey } from './photo-area'
import { imageSize, SlideImageError, toReferenceDataUrl } from './slide-image'
import { ATTACHED_PHOTO, MAX_SLIDE_PHOTOS } from './slide-photos'
import { logoClearanceRule, NO_COPIED_LOGO } from './logo-options'
import { marksClearanceRule, marksForSlide, type TemplateMark } from './mark-options'
import { buildPolaPrompt, MATCH_COVER, MATCH_COVER_LOOK, parseParts, plainText, POLA_LOGO_LINE, type PolaParts } from './pola-gpt'
import { loadTemplateImage } from './templates'
import {
  buildTemplatePrompt, checkPrompt, DEFAULT_SYSTEM, parseSlots, slotPlainText, subjectFaults, templateColors, textFaults, variantFor, type SlotHeadline,
  type TemplateImageNames,
} from './template-system'

export type InputImageKind = 'current' | 'attachment' | 'product' | 'reference' | 'example' | 'sibling'

/** An input image as the prompt describes it; the n-th one is named `image<n>` by 9Router. */
export interface PromptImage {
  kind: InputImageKind
  note?: string
  /** For a reference: which slide of its group it is. */
  label?: ReferenceLabel
  /** For a template: whether its design uses a photo (null until read). */
  photo?: boolean | null
  /** For a template: its small details, stamped after the image is made. */
  marks?: TemplateMark[]
  /** For the owner's photo: its size and the colour its place is painted in; absent when the photo itself is to change. */
  place?: { width: number; height: number; key: PhotoKey }
  /** For the owner's photo: what the owner lets the AI change in it ('' leaves that to the model). */
  change?: string
}

const ROLE_LINES: Record<SlideRole, string> = {
  cover: 'This is the cover slide: a hook that makes people stop and swipe.',
  isi: 'This is an inner content slide: it explains one point.',
  cta: 'This is the closing call-to-action slide.',
}

const NOT_COVER = 'Do not repeat the cover’s hook layout; follow this slide’s own role.'

const REFERENCE_SLIDES: Record<SlideRole, string> = {
  cover: 'the cover slide',
  isi: 'an inner content slide',
  cta: 'the CTA slide',
}

const EXAMPLE_SLIDES: Record<SlideRole, string> = {
  cover: 'cover slide',
  isi: 'inner content slide',
  cta: 'closing CTA slide',
}

/** What a line about an input image depends on besides the image. */
interface ImageContext {
  /** The slide's role; null for a one-image post. */
  role: SlideRole | null
  /** The brand has colours, which replace a style example's own. */
  colors: boolean
  /** One of the owner's photos goes into a PHOTO AREA. */
  placed?: boolean
}

/**
 * A design the owner chose: their own reference, or a Carousely template (a pack from the Acuan panel). It decides
 * the slide's type and look; only the brand's colours and the owner's design rules come before it.
 */
const isChosenDesign = (image: PromptImage) => image.kind === 'reference' || image.kind === 'example'

/**
 * Only the cover and a one-image post copy a chosen design's layout. Inner slides and the CTA take its look and lay
 * out their own text (owner, 2026-12-22): held to the template's composition, longer text left empty areas, forced
 * photos into its frames and squeezed its letters.
 */
const givesLayout = (image: PromptImage, role: SlideRole | null) => isChosenDesign(image) && (role === null || role === 'cover')

/** What an inner slide or CTA takes from the design chosen for its role. */
const lookOnly = (hasBrandColors: boolean) =>
  `Take its look (${referenceLook(hasBrandColors)}) and its typeface, but not its layout: arrange this slide around its own text and content.`

/** What a reference the owner chose gives a slide besides its layout. */
const referenceLook = (hasBrandColors: boolean) =>
  `background treatment, ${hasBrandColors ? '' : 'colour palette, '}typography style with its weight and letter case, and graphic motifs`

/** A chosen reference controls composition and typography; the brand palette controls design colours. */
const REFERENCE_RULES =
  'The owner\'s reference decides the design of this slide. Where the scene\'s wording about layout, colours, fonts or style differs from the reference, the reference wins: take from the scene only what to show.'

/**
 * A typographic template must stay typographic: the scene is written before the design is known and often asks
 * for a photo, which the model then set behind the text. The owner's own photo or attachment still shows.
 */
const NO_PHOTO_RULES =
  'No photographs: the chosen template uses no photo, so neither does this slide. No photographic background, person, product shot or realistic scene, even where the scene describes one; this overrides the scene. Show its idea only with the template\'s own means: type, flat colour areas, shapes and lines, and icons or illustrations only where the template has them; a template of type alone gets type alone.'

const ownPhoto = (images: PromptImage[]) => images.some((image) => image.kind === 'product' || image.kind === 'attachment')

/** Whether a slide follows a template without a photo and shows no photo of the owner's. */
export const typographicOnly = (images: PromptImage[]) =>
  images.some((image) => image.kind === 'example' && image.photo === false) && !ownPhoto(images)

/**
 * The owner's own references are not read for photos (they are many, and change), so the model judges from the
 * image: without this the scene's photo won over a typographic reference.
 */
const REFERENCE_PHOTO_RULES =
  'Photos follow the chosen design: if it uses no photograph (only type, flat colour, shapes, patterns or illustration), this slide has none either, even where the scene describes one; this overrides the scene. Then show the idea with the design\'s own means. If it does use photos, one may appear, placed in its manner.'

/** A chosen design whose use of photos is not known: the owner's reference, or a template not read yet. */
const judgesPhotos = (images: PromptImage[]) =>
  !ownPhoto(images) && !typographicOnly(images) &&
  images.some((image) => image.kind === 'reference' || (image.kind === 'example' && (image.photo ?? null) === null))

const ROLE_NAMES: Record<ColorRole, string> = {
  utama: 'primary',
  sekunder: 'secondary',
  aksen: 'accent',
  latar: 'background',
  teks: 'text',
}

/**
 * Photos of more than one of the owner's products (three house types side by side): each keeps its own look. Without
 * this the model blended them into one, or drew the others after the first.
 */
export function distinctProductsLine(images: PromptImage[]): string | null {
  const named = images.flatMap((image, index) => (image.kind === 'product' ? [{ name: `image${index + 1}`, note: image.note ?? '' }] : []))
  if (new Set(named.map((image) => image.note)).size < 2) return null
  const list = named.map((image) => `${image.name}${image.note ? ` ("${image.note}")` : ''}`).join(', ')
  return `${list} show different real subjects. Show each one exactly as its own photo shows it, where the scene places it; never merge them, swap their features, or draw a made-up one in place of any of them.`
}

/** The product images a slide's photo areas are for, by their names in the prompt; none when the photo itself is to change. */
const placedPhotos = (images: PromptImage[]) =>
  images.flatMap((image, index) => (image.kind === 'product' && image.place ? [{ name: `image${index + 1}`, ...image.place }] : []))

/** What the slide pictures, in place of its scene: told about a house, the model draws one. */
const photoScene = (count: number, key: PhotoKey) =>
  `${count > 1 ? `${count} photographs, each` : 'one photograph,'} painted as a flat ${KEY_HEX[key]} area (see PHOTO AREA)`

/** Where the owner's photos go, for the model that designs around them (photo-area.ts puts them in). */
function photoAreaRule(photos: ReturnType<typeof placedPhotos>, place: 'design' | 'boxes' | 'same' = 'design'): string {
  const editing = place === 'same'
  const { key } = photos[0]
  const hex = KEY_HEX[key]
  const several = photos.length > 1
  const list = photos.map((photo, index) => {
    const ratio = photo.width / photo.height
    const shape = ratio > 1.1 ? 'landscape' : ratio < 0.9 ? 'portrait' : 'about square'
    const name = `${several ? `area ${index + 1}: ` : ''}${photo.name}, a ${shape} photo`
    // An edit keeps the place the photo has: a ratio here made the model narrow it beside an empty half.
    return editing ? name : `${name}, so its area is between ${(ratio * 0.9).toFixed(2)} and ${(ratio * 1.35).toFixed(2)} times as wide as it is high`
  }).join('; ')
  return [
    `PHOTO AREA (the most important rule): ${several ? `the pictures of this slide are ${photos.length} real photos` : 'the picture of this slide is a real photo'} of the owner (${list}). Software puts the original photo${several ? 's' : ''} in after you, so you never draw ${several ? 'them' : 'it'}.`,
    `Paint the whole place of ${several ? 'each photo' : 'the photo'} as one flat, solid, evenly lit area of pure ${key} ${hex}, edge to edge, with no picture, texture, shading or outline inside. Exactly ${photos.length} such area${several ? 's, apart from each other, in reading order' : ''}, and ${hex} nowhere else.`,
    ...(editing
      ? [`The area${several ? 's stand' : ' stands'} exactly where image1 shows ${several ? 'these photos' : 'this photo'}, with the same size and shape, unless the request moves or resizes it. When larger text needs the room, ${several ? 'they keep their' : 'it keeps its'} full width and only ${several ? 'get' : 'gets'} less high: never narrower, with no empty space beside ${several ? 'them' : 'it'}.`]
      : place === 'boxes' ? [`The area${several ? 's are the photo boxes' : ' is the photo box'} named above, whole, and nothing lies over ${several ? 'them' : 'it'}.`]
      : [`${several ? 'Each photo' : photos[0].name} will fill its area completely and what sticks out is cropped, so keep to that shape and make the area big: at least ${several ? 'half of the slide together' : 'half of the slide'}. Put it where the design has its main picture, and use only ${several ? 'these areas' : 'this one area'} even where the design has more pictures: give that room to this area or to the text. Where the design's picture fills the whole slide, ${several ? 'the areas do' : 'the area does'} too, with the text over its calm part.`]),
    `Draw no other picture: no building, house, room, furniture, person, scenery or second photo anywhere on the slide${editing ? ' unless the request asks for it' : ''}.${place === 'boxes' ? '' : ` Text, panels and graphic shapes may lie over the area. Look at ${several ? 'the photos' : photos[0].name} to place them over calm parts (sky, plain wall, floor), never over the main subject, and keep text readable there: on a solid panel, or over a smooth white or black fade painted on top of the ${key}. Every letter keeps at least 6% of the slide's width from the slide's edges.`}`,
  ].join('\n')
}

/** The photos a slide shows, by its own text. */
async function slidePhotos(userId: string, accountId: string | null, input: ImageInput, skipped: string[], signal?: AbortSignal): Promise<SlidePhoto[]> {
  const groupIds = input.productGroupIds.slice(0, MAX_SLIDE_PRODUCTS)
  const wanted = input.photoIds ?? []
  const shown = wanted.includes(ATTACHED_PHOTO) && input.attachedPhoto ? await attachedPhoto(userId, input.attachedPhoto) : null
  if (wanted.includes(ATTACHED_PHOTO) && !shown) skipped.push('lampiran (tidak ditemukan)')
  const photoIds = wanted.filter((id) => id !== ATTACHED_PHOTO)
  const none = groupIds.length === 0 && photoIds.length === 0
  const photos = !accountId || none ? [] : await loadSlidePhotos(userId, accountId, {
    groupIds, photoIds, scene: `${input.scene} ${slotPlainText(input.headline)}`, turn: (input.slide?.index ?? 1) - 1,
  })
  if (accountId && !none && photos.length === 0) skipped.push('gambar produk (tidak ditemukan)')
  const changes = input.photoChanges ?? {}
  return Promise.all([...(shown ? [shown] : []), ...photos].slice(0, MAX_SLIDE_PHOTOS)
    .map((photo) => (photo.id in changes ? editedPhoto(userId, photo, changes[photo.id], skipped, signal) : photo)))
}

const keptOf = (photos: readonly SlidePhoto[]) => photos.filter((photo) => photo.kept).map((photo) => photo.id)

/** The picture the owner attached, shown like one of their own photos. */
async function attachedPhoto(userId: string, path: string): Promise<SlidePhoto | null> {
  const dataUrl = await loadAttachment(userId, path)
  if (!dataUrl) return null
  const bytes = new Uint8Array(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'))
  const { width, height } = await imageSize(bytes)
  return { id: ATTACHED_PHOTO, title: '', tags: [], width, height, bytes, dataUrl: await toReferenceDataUrl(bytes) }
}

/** The one case in which a model may redraw the owner's photo: the owner chose "Ubah dengan AI" for it. */
const redrawnPhoto = (name: string, photo: { note?: string; change?: string }, beside: boolean) =>
  `${name} is the owner's real photo${photo.note ? ` of "${photo.note}"` : ''}. The owner wants it changed: ${photo.change ? `"${photo.change}"` : 'make it cleaner and better lit'}. Draw it into the slide with exactly that change; everything else about its subject (shape, proportions, colours, materials, packaging, label text and logo) stays as in the photo, and nothing the owner did not ask for is added.${beside ? ' This picture is drawn by you, beside the PHOTO AREA: the rule against a second picture is not about it.' : ''}`

/** The model painted no place for the owner's photo, twice: the slide goes back to the queue, never out with a made-up one. */
export class PhotoAreaMissing extends Error {
  override name = 'PhotoAreaMissing'
}

async function drawWithPhotos(request: ImageRequest, photos: SlidePhoto[], key: PhotoKey, signal?: AbortSignal): Promise<Uint8Array> {
  // ChatGPT's model is the one seen to keep a PHOTO AREA flat (2 Jan 2027), so it is asked first for these slides.
  const channel = photos.length > 0 ? { first: 'chatgpt' as const } : {}
  const draw = async (prompt: string) => new Uint8Array(Buffer.from(await generateImage({ ...request, ...channel, prompt }, undefined, signal), 'base64'))
  const first = await draw(request.prompt)
  if (photos.length === 0) return first
  const bytes = photos.map((photo) => photo.bytes)
  let placed = await placePhotos(first, bytes, key)
  // No place, or fewer than there are photos: a slide that compares two houses would show one of them.
  if (!placed || placed.areas.length < photos.length) {
    const fault = placed ? 'left too few places for the photos' : 'drew a picture itself'
    const again = await draw(`${request.prompt}\nThe last attempt ${fault}. Paint exactly ${photos.length} PHOTO AREA${photos.length > 1 ? 'S' : ''} as flat, solid ${KEY_HEX[key]}.`)
    const second = await placePhotos(again, bytes, key)
    if (second && second.areas.length > (placed?.areas.length ?? 0)) placed = second
  }
  if (!placed) throw new PhotoAreaMissing('Gambar belum menyisakan tempat untuk foto aslimu.')
  return placed.bytes
}

function describeInputImage(image: PromptImage, index: number, context: ImageContext): string {
  const name = `image${index + 1}`
  switch (image.kind) {
    case 'current':
      return `${name} is the slide as it is now.`
    case 'attachment':
      return `${name} is an image the owner attached, with this instruction for this slide: "${image.note ?? ''}". Follow it; where it conflicts with the other images or the layout described below, the instruction wins. If the instruction doesn’t say how, decide from the image: a finished design or post means follow its layout and style; a photo of a product, place or person means show it in this slide.`
    case 'example': {
      const slide = context.role ? EXAMPLE_SLIDES[context.role] : 'post'
      if (!givesLayout(image, context.role)) {
        return `${name} is the ${slide} of the design template chosen for this post. ${lookOnly(context.colors)} It belongs to another brand: do not copy its words, logo, brand name, people or products.`
      }
      return `${name} is the ${slide} of the design template chosen for this post: match it. Copy its layout for this slide (where the text and photo sit, whether the text is set over the photo or on a panel, text size and hierarchy, panels, cards, lines and graphic elements, framing and composition) and its look (${referenceLook(context.colors)}). It belongs to another brand: do not copy its words, logo, brand name, people or products.`
    }
    case 'product':
      if (image.change !== undefined) return redrawnPhoto(name, image, context.placed === true)
      if (image.place) return `${name} is the owner's real photo${image.note ? ` of "${image.note}"` : ''}, only to look at (see PHOTO AREA).`
      return `${name} is the owner's real photo${image.note ? ` of "${image.note}"` : ''} (a product, place or person): show this exact one in the scene and preserve its shape, colour, materials, packaging, label and visible branding exactly. Do not redesign it or replace it with a generic one.`
    case 'sibling':
      return `${name} is another inner content slide of this carousel: keep its layout, text placement, colours, typography and lighting, with this slide's own scene, picture and text.`
    case 'reference': {
      const note = image.note ? ` The owner's note about it: "${image.note}".` : ''
      // The owner chose this design for the post: it decides the look, not only the layout.
      if (image.label && image.label !== 'single') {
        if (!givesLayout(image, context.role)) {
          return `${name} is ${REFERENCE_SLIDES[image.label]} of the owner's reference carousel, the design the owner chose for this post. ${lookOnly(context.colors)} Do not copy its words, people, products or logo.${note}`
        }
        return `${name} is ${REFERENCE_SLIDES[image.label]} of the owner's reference carousel, the design the owner chose for this post: match it. Copy its layout for this slide (where the text and photo sit, text size and hierarchy, graphic elements, framing and composition) and its look (${referenceLook(context.colors)}). Do not copy its words, people, products or logo.${note}`
      }
      if (givesLayout(image, context.role)) {
        return `${name} is a design reference: follow its style, composition and mood, and take its look (${referenceLook(context.colors)}); not its words, people, products or logo.${note}`
      }
      return `${name} is a general style reference: take its look (${referenceLook(context.colors)}) and its mood, and use this slide’s own layout for its role. Do not copy its words, people, products or logo.${note}`
    }
  }
}

/** A chosen reference replaces the kit's style and fonts, but never its colour palette. */
function describeBrandVisual(brand: BrandVisual, styled: boolean, ruled: boolean): string[] {
  const lines: string[] = []
  if (brand.name) lines.push(`Brand: ${brand.name}${brand.category ? ` (${brand.category})` : ''}.`)
  if (!ruled && brand.visualStyle) {
    lines.push(
      styled
        ? `Visual style of the owner's past posts (take only its mood and imagery; colours and fonts follow the brand settings): ${brand.visualStyle}`
        : `Visual style: ${brand.visualStyle}`,
    )
  }
  if (brand.colors.length > 0) {
    const colors = brand.colors.map((color) => `${ROLE_NAMES[color.role]} ${color.hex}`).join(', ')
    lines.push(`Brand colours: ${colors}. Use them for backgrounds, graphic elements and text, even where an input image uses other colours.`)
  }
  if (ruled) return lines
  const fonts = [brand.headingFont && `headings ${brand.headingFont}`, brand.bodyFont && `body ${brand.bodyFont}`].filter(Boolean)
  if (fonts.length > 0) lines.push(`Brand fonts: ${fonts.join(', ')}.`)
  return lines
}

/**
 * What every image with text keeps to, whatever the brand: the model otherwise squeezes fonts, adds drop shadows
 * and outlines, and colours words in ways that look dated.
 */
export const TYPOGRAPHY_RULES = [
  'Typography: crisp, modern and professional, like a well-designed, current Instagram post by a professional designer.',
  'Draw the fonts at their normal proportions: never condensed, compressed, squashed, stretched or distorted letters.',
  'Flat text only: no drop shadows, outlines, strokes, glows, bevels, 3D effects or gradient fills on letters.',
  'Strong contrast: dark text on light areas or light text on dark areas; set text on a plain area or a solid panel, never directly over a busy part of a photo.',
  'At most two font weights and one accent colour for text; no rainbow, neon or multi-coloured words.',
  'Clear hierarchy with generous line spacing, and at least 8% margin from every edge.',
].join(' ')

/** Templates often set text close to the edge, which Instagram's crop and phone corners then cut. */
const SAFE_MARGIN =
  'Safe area: keep every letter at least 7% of the slide\'s width away from each edge (top, bottom, left and right), even where the design sets its text closer; move the text inwards, not the design.'

/** TYPOGRAPHY_RULES for a slide that follows a chosen design: where and how text sits is the design's. */
const CHOSEN_TYPOGRAPHY_RULES = [
  'Typography: crisp and professional; draw the fonts at their normal proportions, never condensed, squashed or distorted.',
  // A long headline in a design made for three short words came out in narrow, squeezed letters (2026-12-22).
  'Match the design\'s typeface in its width and letter spacing too: wide letters stay wide. Where the text is longer than the design\'s, use more lines or a smaller size, never narrower or tighter letters.',
  'Keep every word legible at phone size: where the design sets text over a photo, keep that placement and give the text enough contrast with the photo behind it.',
  'No effects on letters that the design does not have.',
  SAFE_MARGIN,
].join(' ')

/**
 * Every layout without a chosen design keeps to these: photos ran off the edges and text got cut off in the feed.
 * The rule of 2026-12-22 that stacked everything in full-width bands is gone: it forbade the big headline beside an
 * illustration that the pola design (SPEK-POLA-GPT.md) is built on.
 */
export const LAYOUT_RULES = [
  'Layout: the text and the imagery each get their own area and never overlap.',
  'Keep every photo, card, panel and text block fully inside the frame with clear margins: nothing cut off at the edges, except a background photo that fills the whole frame.',
].join(' ')

/**
 * A single post with more text than a carousel slide holds is a text-led design (a cheat sheet, a list of examples):
 * the owner's own layout, colours and fonts in the scene win over the generic band, colour and font rules.
 */
const TEXT_DESIGN_RULES = [
  'This is a text-led single post, like a well-designed educational cheat sheet: the text is the whole content and takes most of the frame; any icons stay small.',
  'Follow the layout, sections, columns, boxes, colours, fonts and emphasis described in the scene exactly; they override any general layout or colour rule here.',
  'Set the text in a clear hierarchy: the title largest, then headings, then body lines, all legible at phone size; keep every line, number and emoji in its given order.',
  'Typography: crisp and modern; normal letter proportions, never condensed or squashed; flat text with no drop shadows, outlines or glows; strong contrast; at least 5% margin from every edge.',
].join(' ')

/** The image model otherwise shortens text to fit the space a big photo leaves. */
const TEXT_IN_FULL =
  'Every word of the text must appear in full and spelled exactly as given: never abbreviate, shorten, paraphrase or leave out words. Give the text the room it needs; when space is tight, make the photo or graphic smaller, never the text.'

/**
 * TEXT_IN_FULL for a slide that takes its layout from a chosen design: making room by shrinking the photos turned a
 * template's photo grid into a text column, so the text fits the design instead.
 */
const TEXT_IN_DESIGN =
  'Every word of the text must appear in full and spelled exactly as given: never abbreviate, shorten, paraphrase or leave out words. Fit it into the design\'s own text areas: where it is longer than the design\'s text, set it smaller or spread it over the design\'s text places; never change the composition to make room.'

/** The cover held to its template: the same photos, panels and graphic elements at the same places. */
const KEEP_COMPOSITION =
  'Keep the template\'s composition for this slide exactly: the same arrangement and number of photos, grid cells, panels, big numerals and graphic elements, at the same places and proportions. Change only the words and what the photos or graphics show.'

const TEXT_LEADS =
  'On this inner slide the text is the main element and takes the larger share of the slide; any photo or product is smaller and supports it.'

/** Inner slides and the CTA under a chosen design: its look, with a layout made for their own text (givesLayout). */
const FLEXIBLE_LAYOUTS: Record<Exclude<LayoutRole, 'cover' | 'single'>, string> = {
  isi: 'Inner slide layout, made for this text rather than copied from the design: the heading and body sized to fill the slide comfortably with even spacing and no large empty areas. Show a picture only where the scene asks for one and it helps the point, sized to the room the text leaves; otherwise balance the slide with the design\'s own graphic motifs.',
  cta: 'Closing slide layout, made for this text rather than copied from the design: the call to action as the main element, large and clear, the rest set around it with even spacing and no large empty areas. Show a picture only where the scene asks for one and it helps.',
}

const MODERN_LOOK =
  'Overall: contemporary and uncluttered; no clip-art, stock-template look, lens flares, glossy effects, heavy vignettes or busy borders. Every card, box, table cell or button of the slide\'s own layout holds words from the given text; never draw empty ones or empty photo frames as decoration. Photos, people and objects keep their natural proportions: crop them to fit a frame, never stretch or squash them.'

/**
 * Screens came out as grey bars in blank windows (owner, 2026-12-22), because the text rule forbids other words and
 * MODERN_LOOK forbade boxes without the given text: what a pictured device shows must look real. Only for a scene
 * that shows one (SCREEN_WORDS): on every slide it pushed phones and websites into topics without them.
 */
const SCREEN_WORDS = /\b(phones?|smartphones?|laptops?|computers?|tablets?|monitors?|screens?|websites?|apps?|dashboards?|interfaces?|documents?|charts?|graphs?|signs?)\b/i

const DETAILED_SCREENS =
  'A phone, laptop, website, app, document, sign or chart in the picture shows believable, detailed content that fits the topic: a real-looking interface with photos, icons, buttons, numbers and short labels, never grey placeholder bars, blank boxes or empty windows. Words inside it are small, part of the picture, and the only words allowed besides the given text.'

/** Role layouts when the owner's own visual style leads and no reference was sent for the role. */
const PLAIN_LAYOUTS: Record<LayoutRole, string> = {
  cover: 'Cover layout: the hook as a large headline in the upper part, one clear focal image or graphic below it, plenty of breathing room.',
  isi: 'Inner slide layout: a small slide number, a bold heading and the remaining lines as calm body text in a clear column.',
  cta: 'CTA layout: one short line and the action as a simple button or pill shape, the brand handle small at the bottom.',
  single: 'Layout: one clear focal point with the text in a calm area and generous margins.',
}

/**
 * The image prompt, in English because image models follow it best. The headline goes in quotes so the model writes
 * exactly that; without one the model is told to write nothing, since otherwise it adds words of its own.
 *
 * A carousel's slides share one design system (style, fonts, colours, motifs) but each role has its own layout: the
 * cover copies the chosen design's (owner reference or template), inner slides and the CTA take only its look and get
 * a layout made for their text (FLEXIBLE_LAYOUTS); without a chosen design, the design style's recipe for the role.
 * The cover is never sent to the other slides, so they don't copy it.
 */
export function buildImagePrompt(
  input: Pick<ImageInput, 'scene' | 'headline' | 'format' | 'slide'> & Partial<Pick<ImageInput, 'includeLogo' | 'style'>>,
  kit: BrandVisual | null,
  images: PromptImage[],
  /** The template's small details this slide gets stamped (marksForSlide): the model keeps their places free. */
  marks: TemplateMark[] = [],
): string {
  // A style picked for this post takes the place of the brand's own and of the look read from its past posts.
  const brand = kit && input.style ? { ...kit, designStyle: input.style, visualStyle: '' } : kit
  const lines = [`An Instagram post image, ${IMAGE_FORMATS[input.format].aspect}.`]
  const carousel = input.slide !== null && input.slide.count > 1
  if (input.slide && carousel) {
    lines.push(
      `It is slide ${input.slide.index} of ${input.slide.count} of one carousel. All slides share one design system: the same background treatment, margins, fonts, text colours and graphic motifs, so they read as one set when swiped. A product, building, place or person that appears on several slides must look identical on each of them (same shape, colours, materials and facade). The cover, the inner slides and the closing slide each have their own layout for their role.`,
    )
  }
  const role = carousel ? (input.slide?.role ?? null) : null
  // A design for this slide's role shows its layout; "no big title" would only take its big numerals away.
  const reference = images.some((image) => givesLayout(image, role))
  if (role) lines.push(ROLE_LINES[role])
  if (role && role !== 'cover' && !reference) lines.push(NOT_COVER)
  const photos = placedPhotos(images)
  lines.push(`Scene: ${photos.length > 0 ? photoScene(photos.length, photos[0].key) : input.scene}`)
  const context: ImageContext = { role, colors: (brand?.colors.length ?? 0) > 0, placed: photos.length > 0 }
  lines.push(...images.map((image, index) => describeInputImage(image, index, context)))
  if (photos.length > 0) lines.push(photoAreaRule(photos))
  // A design the owner chose for this post: it decides the look of the slide, whichever part it lends the layout to.
  const ruled = images.some(isChosenDesign)
  if (ruled) {
    lines.push(REFERENCE_RULES)
    if (context.colors) lines.push('Colour exception: use the brand colours below instead of the reference palette for backgrounds, graphic elements and text. Preserve the reference layout and typography, and do not recolour real products, people or logos.')
  }
  if (typographicOnly(images)) lines.push(NO_PHOTO_RULES)
  else if (judgesPhotos(images)) lines.push(REFERENCE_PHOTO_RULES)
  if (reference && role) lines.push(KEEP_COMPOSITION)

  // A chosen design is the complete design authority. Admin styles and generic brand visual settings are fallbacks,
  // not ingredients to mix into a design the owner already supplied.
  const style = ruled ? null : styleForBrand(brand ?? (input.style ? { designStyle: input.style, visualStyle: '' } : null))
  // A chosen design shows the cover's layout, and a later inner slide follows its sibling's; the recipe would only
  // compete. A text-led single post brings its own layout in the scene.
  const textDesign = !carousel && input.headline.length > HEADLINE_MAX_LENGTH
  const ownLayout = textDesign || reference || images.some((image) => image.kind === 'sibling')
  const layoutRole: LayoutRole = role ?? 'single'
  if (style) {
    lines.push(`Design style: ${style.label}. ${style.look}`)
    if (!ownLayout) lines.push(style.layouts[layoutRole])
  } else if (!ownLayout) {
    lines.push(ruled && (layoutRole === 'isi' || layoutRole === 'cta') ? FLEXIBLE_LAYOUTS[layoutRole] : PLAIN_LAYOUTS[layoutRole])
  }
  if (!textDesign && !reference) lines.push(LAYOUT_RULES)

  // The owner's fonts on every slide, so a carousel never switches typefaces; a chosen reference brings its own.
  const headingFont = brand?.headingFont || style?.headingFont || DEFAULT_HEADING_FONT
  const bodyFont = brand?.bodyFont || style?.bodyFont || DEFAULT_BODY_FONT
  if (input.headline) {
    const multiline = input.headline.includes('\n')
    const breaks = multiline ? ' Keep its line breaks; the first line is the headline.' : ''
    const fonts = ruled
      ? multiline
        ? ' Set the first line the way the reference sets its headline and the other lines the way it sets its body text: the same typeface style, weight and letter case.'
        : ' Set it the way the reference sets its headline: the same typeface style, weight and letter case.'
      : multiline
        ? ` Set the first line in ${headingFont} bold and the other lines in ${bodyFont} regular, clearly smaller (or close matches).`
        : ` Set it in ${headingFont} bold, or a close match.`
    if (textDesign) {
      lines.push(
        `Text: render exactly this text and no other words: "${input.headline}". Keep its line breaks and order. Use the fonts the scene names; otherwise ${headingFont} bold for headings and ${bodyFont} for the rest.`,
      )
      lines.push(TEXT_IN_FULL, TEXT_DESIGN_RULES)
    } else {
      const size = reference ? 'Set it at the sizes the design uses' : 'Make it large'
      lines.push(
        `Text: render exactly this text and no other words: "${input.headline}".${breaks} ${size}, legible and fully inside the frame.${fonts}`,
      )
      lines.push(reference ? TEXT_IN_DESIGN : TEXT_IN_FULL)
      if (role === 'isi' && !ownLayout) lines.push(TEXT_LEADS)
      // A chosen design may set text over a photo: the generic "text on a plain panel" rule would undo its layout.
      lines.push(ruled ? CHOSEN_TYPOGRAPHY_RULES : TYPOGRAPHY_RULES)
    }
    if (SCREEN_WORDS.test(input.scene)) lines.push(DETAILED_SCREENS)
  } else {
    lines.push('Text: none. No words, letters, numbers, captions or watermarks, and no logos.')
  }
  if (images.some((image) => image.kind === 'reference' || image.kind === 'example')) lines.push(NO_COPIED_LOGO)
  // The logo is stamped afterwards (storeSlideImage), the same on every slide: the model only leaves its place free.
  if (input.includeLogo && brand?.logoPlacement) lines.push(logoClearanceRule(brand.logoPlacement))
  if (marks.length > 0) lines.push(marksClearanceRule(marks))
  lines.push(MODERN_LOOK)
  // Brand colours always apply; a chosen reference still supplies the typography.
  if (brand) lines.push(...describeBrandVisual(brand, style !== null || reference, ruled))
  // Last and outside the reference check: the owner's limits beat a reference, a style and the scene.
  if (brand?.designRules) lines.push(`Owner's design rules (always follow, they override the scene and any reference): ${brand.designRules}`)
  return lines.join('\n')
}

/** Squashed letters and people in edited slides (owner, 2026-12-23), worded like the template rule that avoids them. */
export const EDIT_PROPORTIONS =
  "Letters keep the width and weight of image1's typeface and strong contrast with what is behind them: never condense, compress or stretch them. When text needs more room, wrap it onto another line or move other elements, never narrow the letters. People, buildings and objects keep their natural proportions: never squash or stretch them."

/**
 * The prompt for a slide the owner changes. Their own words lead, and none of buildImagePrompt's design rules are here:
 * "keep the template's composition exactly" and "the sizes the design uses" used to win over "perbesar teksnya", so
 * the slide came back the same however often they asked. image1 already carries the design.
 */
export function buildEditPrompt(
  input: Pick<ImageInput, 'scene' | 'headline' | 'format' | 'slide'> & Partial<Pick<ImageInput, 'includeLogo'>>,
  { instruction, change }: Pick<NonNullable<ImageInput['edit']>, 'instruction' | 'change'>,
  brand: BrandVisual | null,
  images: PromptImage[],
  marks: TemplateMark[] = [],
): string {
  const context: ImageContext = { role: input.slide?.role ?? null, colors: (brand?.colors.length ?? 0) > 0, placed: images.some((image) => image.place) }
  const photos = placedPhotos(images)
  const lines = [
    `Edit image1, an Instagram post image, ${IMAGE_FORMATS[input.format].aspect}. Return the whole edited image.`,
    ...images.map((image, index) => describeInputImage(image, index, context)),
    ...(photos.length > 0 ? [photoAreaRule(photos, 'same')] : [distinctProductsLine(images)].filter((line) => line !== null)),
    `The owner asked for this change: "${instruction}". It wins over everything else here.`,
  ]
  if (change) lines.push(`In concrete terms: ${change}`)
  lines.push(
    'Carry out every part of it fully, so the difference is obvious next to image1, never a subtle tweak.',
    // Said unconditionally, this made every edit enlarge the text, which the model then fit into the same width with
    // condensed letters (owner's PARKSPRING slide, 2026-12-23: "fontnya gepeng").
    'Only when the request asks for larger text or a smaller picture: larger text is at least a third larger than in image1, and a smaller picture at least a third smaller, with the other elements moved and resized to make the room. Otherwise text and pictures keep their size in image1.',
    'Everything the request does not touch stays as in image1: people, products, background, colours, typefaces and graphic elements.',
    `The slide after the edit (the owner's request wins where this differs): ${photos.length > 0 ? photoScene(photos.length, photos[0].key) : input.scene}`,
    input.headline
      ? `Text: render exactly this text and no other words: "${input.headline}".${input.headline.includes('\n') ? ' Keep its line breaks; the first line is the headline.' : ''} Every word appears once, in full and spelled exactly as given. A swipe cue (such as "Geser ke kanan" in its pill) or page number of image1 stays too, words included.`
      : 'Text: keep every word of image1 exactly as it is unless the request changes it, and add no other words.',
    EDIT_PROPORTIONS,
    SAFE_MARGIN,
  )
  if (input.includeLogo && brand?.logoPlacement) lines.push(logoClearanceRule(brand.logoPlacement))
  if (marks.length > 0) lines.push(marksClearanceRule(marks))
  if (brand && context.colors) {
    lines.push(`Brand colours, for anything new or recoloured: ${brand.colors.map((color) => `${ROLE_NAMES[color.role]} ${color.hex}`).join(', ')}.`)
  }
  if (brand?.designRules) lines.push(`Owner's design rules (follow them except where the request says otherwise): ${brand.designRules}`)
  return lines.join('\n')
}

/** A pola slide's parts and role (SPEK-POLA-GPT.md): a carousel slide without a chosen design whose headline has parts. */
export function polaSlide(input: Pick<ImageInput, 'headline' | 'slide' | 'referenceImageId' | 'example'>): { parts: PolaParts; role: SlideRole } | null {
  const role = input.slide && input.slide.count > 1 ? input.slide.role : null
  if (!role || input.referenceImageId || input.example) return null
  const parts = parseParts(input.headline)
  return parts ? { parts, role } : null
}

/**
 * The prompt of a pola slide: the spec's fixed layout in the post's colours, with lines for its input images. Slides
 * 2..N get the finished cover (the sibling) to match; the owner's product photo takes the 3D object's place.
 */
export function buildPolaImagePrompt(
  input: Pick<ImageInput, 'scene' | 'slide' | 'includeLogo' | 'palette' | 'language'>,
  pola: { parts: PolaParts; role: SlideRole },
  brand: BrandVisual | null,
  images: PromptImage[],
): string {
  const photos = placedPhotos(images)
  const extra = images.flatMap((image, index) => {
    const name = `image${index + 1}`
    if (image.kind === 'sibling') return [`${name} is the reference slide: slide 1 of this carousel, already finished. ${photos.length > 0 ? MATCH_COVER_LOOK : MATCH_COVER}`]
    if (image.change !== undefined) return [`${redrawnPhoto(name, image, photos.length > 0)} It takes the place of the 3D object.`]
    return []
  })
  if (photos.length > 0) extra.push(photoAreaRule(photos, 'boxes'))
  if (brand?.designRules) extra.push(`Owner's design rules (always follow, they override everything above): ${brand.designRules}`)
  const slide = input.slide
  return buildPolaPrompt(
    {
      role: pola.role,
      index: slide?.index ?? 1,
      total: slide?.count ?? 1,
      parts: pola.parts,
      illustration: input.scene,
      photos: photos.length,
    },
    {
      // A post without a brand kit still has its palette.
      colors: brand?.colors ?? [...postColors(input.palette, [])],
      style: templateStyleForBrand(brand),
      headingFont: brand?.headingFont,
      bodyFont: brand?.bodyFont,
      logo: Boolean(input.includeLogo && brand?.logoPlacement),
      language: input.language ?? 'id',
    },
    extra,
  )
}

const SKIPPED_LABELS: Record<InputImageKind, string> = {
  current: 'gambar slide ini',
  attachment: 'lampiran',
  product: 'gambar produk',
  reference: 'referensi',
  example: 'template desain',
  sibling: 'slide lain',
}

interface PackedImages {
  images: string[]
  described: PromptImage[]
  /** The owner's photos whose place stays free on the slide, in the order the prompt names them. */
  photos: SlidePhoto[]
  /** Owner-facing reasons, e.g. "logo (belum ada)". */
  skipped: string[]
}

/**
 * Input images in priority order: current slide, the owner's attachment, product identity, design reference or style
 * example, sibling inner slide. An edit leaves the last three out: the slide itself already has the design. They are packed only while they fit the 1 MB request limit in front of 9Router. The
 * logo is not among them: it is stamped in code after the image is made (logo-stamp.ts).
 */
async function packImages(userId: string, input: ImageInput, photos: SlidePhoto[], key: PhotoKey, skipped: string[]): Promise<PackedImages> {
  const packed: PackedImages = { images: [], described: [], photos: [], skipped }
  const { edit, attachment } = input
  const { siblingImage, referenceImageId, example } = edit ? { siblingImage: null, referenceImageId: null, example: null } : input
  const candidates: {
    kind: InputImageKind
    load: () => Promise<{ dataUrl: string; note?: string; label?: ReferenceLabel; photo?: boolean | null; marks?: TemplateMark[]; place?: PromptImage['place']; change?: string; original?: SlidePhoto } | null>
  }[] = []
  if (edit) candidates.push({ kind: 'current', load: async () => ({ dataUrl: edit.image }) })
  if (attachment) {
    candidates.push({
      kind: 'attachment',
      load: async () => {
        const dataUrl = 'dataUrl' in attachment ? attachment.dataUrl : await loadAttachment(userId, attachment.path, { small: true })
        return dataUrl ? { dataUrl, note: attachment.note } : null
      },
    })
  }
  for (const photo of photos) {
    const redrawn = photo.change !== undefined && !edit?.changesPhoto
    // The slide being edited shows the changed photo already; the original would only undo that.
    if (redrawn && edit) continue
    candidates.push({ kind: 'product', load: async () => ({ dataUrl: photo.dataUrl, note: photo.title, ...(redrawn ? { change: photo.change } : edit?.changesPhoto ? {} : { place: { width: photo.width, height: photo.height, key }, original: photo }) }) })
  }
  if (referenceImageId) candidates.push({ kind: 'reference', load: () => loadReferenceImage(userId, referenceImageId) })
  if (example) {
    candidates.push({
      kind: 'example',
      load: async () => {
        const template = await loadTemplateImage(example)
        return template ? { dataUrl: template.dataUrl, photo: template.photo, marks: template.marks } : null
      },
    })
  }
  if (siblingImage) candidates.push({ kind: 'sibling', load: async () => ({ dataUrl: siblingImage }) })

  let used = 0
  const followsDesign = () => packed.described.some((image) => image.kind === 'reference' || image.kind === 'example')
  for (const candidate of candidates) {
    // A slide with a reference or example of its own follows that, never another slide the AI made.
    if (candidate.kind === 'sibling' && followsDesign()) continue
    const loaded = await candidate.load()
    if (!loaded) {
      packed.skipped.push(`${SKIPPED_LABELS[candidate.kind]} (tidak ditemukan)`)
      continue
    }
    if (used + loaded.dataUrl.length > VISUAL_BODY_BUDGET) {
      packed.skipped.push(`${SKIPPED_LABELS[candidate.kind]} (terlalu besar untuk batas 1 MB 9Router)`)
      continue
    }
    used += loaded.dataUrl.length
    packed.images.push(loaded.dataUrl)
    if (loaded.original) packed.photos.push(loaded.original)
    packed.described.push({ kind: candidate.kind, note: loaded.note, label: loaded.label, photo: loaded.photo, marks: loaded.marks, place: loaded.place, change: loaded.change })
  }
  return packed
}

/** Images still come out without the brand when the kit can't be read; they are just not on-brand. */
async function orNull<T>(load: () => Promise<T | null>, what: string): Promise<T | null> {
  try {
    return await load()
  } catch (error) {
    console.error(`[gambar] ${what} gagal dimuat, lanjut tanpa itu:`, describeError(error))
    return null
  }
}

export interface DrawnImage {
  /** As the provider sent them; src/lib/slide-image.ts makes them Instagram-ready. */
  bytes: Uint8Array
  prompt: string
  sent: InputImageKind[]
  skipped: string[]
  /** Photos that were to get another background and did not. */
  kept: string[]
  /** The template's small details to stamp on it (storeSlideImage), with what they show. */
  marks: { marks: TemplateMark[]; slide: { index: number; count: number } | null; handle: string | null }
  /** Fitted whole into the format, not cropped (storeSlideImage): a pola slide and a template slide. */
  pola: boolean
  /** The logo goes in the pola slide's top-left corner; false (a template slide) keeps Brand › Logo's place. */
  logoArea?: boolean
  /** Fraction of each edge that may be cropped towards the format before padding (padToFormat); a template slide's. */
  edgeTrim?: number
  /** A template slide read back after drawing: the faults of the image kept, and whether it is the redraw. */
  check?: { faults: string[]; redrawn: boolean; first?: string[] }
}

/** The connected account's username, for a handle mark; null for another account or when it cannot be read. */
async function accountHandle(userId: string, accountId: string | null): Promise<string | null> {
  if (!accountId) return null
  const [connected, connection] = await Promise.all([getConnectedAccountId(userId), getConnection(userId)])
  return connected === accountId && connection?.username ? connection.username : null
}

/**
 * One image from 9Router. Not logged or charged here: callers wrap it in runLogged with their own task and cost,
 * and log the prompt and byte count, never image data. The brand, logo and products are the given account's, never
 * whichever is connected now; without an account (an old post) the image comes out without them.
 */
export async function drawImage(userId: string, accountId: string | null, given: ImageInput, signal?: AbortSignal): Promise<DrawnImage> {
  signal?.throwIfAborted()
  const template = templateSlide(given)
  if (template) return drawTemplateSlide(userId, accountId, given, template, signal)
  // A template slide drawn any other way (an edit, or its design gone) gets its text without the markers.
  const input = parseSlots(given.headline) ? { ...given, headline: slotPlainText(given.headline) } : given
  const skipped: string[] = []
  const [kit, photos] = await Promise.all([orNull(async () => (accountId ? getBrandVisual(userId, accountId) : null), 'brand kit'), slidePhotos(userId, accountId, input, skipped, signal)])
  const brand = kit && { ...kit, colors: [...postColors(input.palette, kit.colors)] }
  const key = photoKey((brand?.colors ?? postColors(input.palette, [])).map((color) => color.hex))
  const packed = await packImages(userId, input, photos, key, skipped)
  const pola = polaSlide(input)
  const { edit, example } = input
  // An edit doesn't send the template, but its small details are stamped again.
  const templateMarks = (edit && example
    ? (await orNull(() => loadTemplateImage(example), 'detail template'))?.marks
    : packed.described.find((image) => image.kind === 'example')?.marks) ?? []
  const handle = templateMarks.some((mark) => mark.kind === 'handle') ? await orNull(() => accountHandle(userId, accountId), 'handle akun') : null
  const logoZone = input.includeLogo && brand?.logoPlacement ? brand.logoPlacement.position : null
  const marks = marksForSlide(templateMarks, input.slide, logoZone, handle)
  const prompt = pola
    ? edit
      // The edit prompt's text without the markers, and the logo kept to the pola slide's top-left corner.
      ? [buildEditPrompt({ ...input, headline: plainText(input.headline), includeLogo: false }, edit, brand, packed.described, marks),
        ...(input.includeLogo && brand?.logoPlacement ? [`Top-left corner: ${POLA_LOGO_LINE}`] : [])].join('\n')
      : buildPolaImagePrompt(input, pola, brand, packed.described)
    : edit ? buildEditPrompt(input, edit, brand, packed.described, marks) : buildImagePrompt(input, brand, packed.described, marks)
  signal?.throwIfAborted()
  const bytes = await drawWithPhotos({ prompt, size: IMAGE_FORMATS[input.format].size, images: packed.images, group: input.postId, everyChannel: true }, packed.photos, key, signal)
  return {
    bytes,
    prompt,
    sent: packed.described.map((image) => image.kind),
    skipped: packed.skipped,
    kept: keptOf(photos),
    marks: { marks, slide: input.slide ? { index: input.slide.index, count: input.slide.count } : null, handle },
    pola: pola !== null,
  }
}

/** Asked of the image model for a template slide: 4:5 straight away, padded to the format afterwards (SPEK §5). */
const TEMPLATE_SIZES: Record<ImageFormat, string> = { '4:5': '1122x1402', '1:1': '1024x1024' }
/**
 * The model sometimes returns a template slide a little off 4:5 (owner's PARKSPRING cover, 2026-12-23: 28 px brown bars
 * each side). Each edge may lose up to 3% (42 px of 1402) to fill the frame, about the template's 40 px text margin.
 */
const TEMPLATE_EDGE_TRIM = 0.03
/**
 * A slide is drawn a second time only for wrong text, and only when the first image came within this time. Subject
 * faults alone never redraw it: on 2026-12-25 they flagged the owner's own houses as the template's on almost every
 * PARKSPRING slide, and each redraw added one to two minutes on the single Google Gemini VPS queue.
 */
const REDRAW_WITHIN_MS = 120_000

/** A template-mode slide (template-system.ts): a carousel slide, not an edit, whose headline carries slots. */
export function templateSlide(input: Pick<ImageInput, 'headline' | 'slide' | 'edit' | 'design'>):
  { slots: SlotHeadline; role: SlideRole; design: SlideDesign } | null {
  const role = input.slide && input.slide.count > 1 ? input.slide.role : null
  const slots = parseSlots(input.headline)
  return role && slots && input.design && !input.edit ? { slots, role, design: input.design } : null
}

/**
 * A template slide: every template image with its role, then this post's finished cover and the slide before this one,
 * then the owner's product photos, packed in that order into the request limit; the prompt names each by what was
 * actually sent. The image is fitted whole into the format (`pola`), never cropped.
 */
async function drawTemplateSlide(
  userId: string,
  accountId: string | null,
  input: ImageInput,
  { slots, role, design }: { slots: SlotHeadline; role: SlideRole; design: SlideDesign },
  signal?: AbortSignal,
): Promise<DrawnImage> {
  const kit = await orNull(async () => (accountId ? getBrandVisual(userId, accountId) : null), 'brand kit')
  const images: string[] = []
  const sent: InputImageKind[] = []
  const skipped: string[] = []
  let used = 0
  const add = (dataUrl: string, kind: InputImageKind, label: string): string | null => {
    if (used + dataUrl.length > VISUAL_BODY_BUDGET) {
      skipped.push(`${label} (terlalu besar untuk batas 1 MB 9Router)`)
      return null
    }
    used += dataUrl.length
    images.push(dataUrl)
    sent.push(kind)
    return `image${images.length}`
  }
  const names: TemplateImageNames = { templates: [], cover: null, previous: null }
  for (const item of design.templates) {
    const name = add(item.dataUrl, input.referenceImageId ? 'reference' : 'example', SKIPPED_LABELS.example)
    if (name) names.templates.push({ role: item.role, name })
  }
  const index = input.slide?.index ?? 1
  if (role !== 'cover' && design.cover) names.cover = add(design.cover, 'sibling', SKIPPED_LABELS.sibling)
  const extra: string[] = []
  const system = slots.system ?? DEFAULT_SYSTEM
  // The post's palette or the brand's colours; none, or the owner's "Warna template", keeps the template's own.
  const palette = input.original && !input.palette ? [] : postColors(input.palette, kit?.colors ?? [])
  const key = photoKey([...palette.map((color) => color.hex), ...Object.values(system.palette).flatMap((hex) => hex ?? [])])
  const photos: SlidePhoto[] = []
  const places: ReturnType<typeof placedPhotos> = []
  const redrawn: { name: string; note: string; change: string }[] = []
  const wanted = await slidePhotos(userId, accountId, input, skipped, signal)
  for (const photo of wanted) {
    if (photo.change !== undefined) {
      const name = add(photo.dataUrl, 'product', SKIPPED_LABELS.product)
      if (name) redrawn.push({ name, note: photo.title, change: photo.change })
      continue
    }
    // Without room to show it to the model its place still stays free: left out, the model would make up a house.
    const name = add(photo.dataUrl, 'product', SKIPPED_LABELS.product) ?? 'a photo not attached here'
    photos.push(photo)
    places.push({ name, width: photo.width, height: photo.height, key })
  }
  if (index > 2 && design.previous) names.previous = add(design.previous, 'sibling', SKIPPED_LABELS.sibling)
  if (places.length > 0) extra.push(photoAreaRule(places))
  for (const photo of redrawn) extra.push(redrawnPhoto(photo.name, photo, places.length > 0))
  const logoZone = input.includeLogo && kit?.logoPlacement ? kit.logoPlacement.position : null
  const handle = design.marks.some((mark) => mark.kind === 'handle') ? await orNull(() => accountHandle(userId, accountId), 'handle akun') : null
  const marks = marksForSlide(design.marks, input.slide, logoZone, handle)
  if (input.includeLogo && kit?.logoPlacement) extra.push(logoClearanceRule(kit.logoPlacement))
  if (marks.length > 0) extra.push(marksClearanceRule(marks))
  if (kit?.designRules) extra.push(`Owner's design rules (always follow, they override everything above): ${kit.designRules}`)
  const total = input.slide?.count ?? 1
  const isiName = names.templates.find((item) => item.role === 'isi')?.name ?? names.templates[0]?.name ?? 'the reference'
  const prompt = buildTemplatePrompt({
    role,
    index,
    total,
    system,
    slots: slots.slots,
    scene: photos.length > 0 ? photoScene(photos.length, key) : input.scene,
    colors: templateColors(system, palette),
    extra,
    ownPhoto: photos.length > 0 || redrawn.length > 0,
    pack: design.pack,
    aspect: IMAGE_FORMATS[input.format].aspect,
    language: input.language,
  }, names, variantFor(system, index - 2, `as in ${isiName}`))
  signal?.throwIfAborted()
  const draw = (text: string) => drawWithPhotos({ prompt: text, size: TEMPLATE_SIZES[input.format], images, group: input.postId, everyChannel: true }, photos, key, signal)
  // Read the slide back (QA-FINAL-2 H1, H2): its text against the slots, and none of the template's own subjects. A
  // slide with wrong text is drawn once more with its faults named (REDRAW_WITHIN_MS), and the one with fewer is kept.
  const expected = slots.slots.map((slot) => slot.text)
  const shown = [input.scene, ...photos.flatMap((photo) => [photo.title, ...photo.tags])].join(' ')
  const check = (bytes: Uint8Array) => checkSlide(bytes, expected, system.subjects, shown, signal)
  const started = Date.now()
  let bytes = await draw(prompt)
  let kept = prompt
  let result: DrawnImage['check']
  const read = await check(bytes)
  const faults = read && [...read.text, ...read.subject]
  if (read && faults && read.text.length > 0 && Date.now() - started < REDRAW_WITHIN_MS) {
    const retry = `${prompt}\nThe last attempt at this slide had these faults; fix them: ${faults.join('; ')}.`
    const second = await draw(retry)
    const reread = await check(second)
    const again = reread && [...reread.text, ...reread.subject]
    if (again && again.length < faults.length) {
      bytes = second
      kept = retry
      result = { faults: again, redrawn: true, first: faults }
    } else result = { faults, redrawn: false, first: again ?? undefined }
  } else if (faults) result = { faults, redrawn: false }
  return {
    bytes,
    prompt: kept,
    sent,
    skipped,
    kept: keptOf(wanted),
    marks: { marks, slide: input.slide ? { index: input.slide.index, count: input.slide.count } : null, handle },
    pola: true,
    logoArea: false,
    edgeTrim: TEMPLATE_EDGE_TRIM,
    check: result,
  }
}

/** The width a drawn slide is read back at: small text must stay legible. */
const CHECK_WIDTH = 1080

/** The faults of a drawn template slide; null when it could not be read back, which never stops the slide. */
async function checkSlide(bytes: Uint8Array, expected: string[], subjects: string[], scene: string, signal?: AbortSignal): Promise<{ text: string[]; subject: string[] } | null> {
  try {
    const url = await toReferenceDataUrl(bytes, CHECK_WIDTH)
    const answer = readJson(await chatCompletion([{ role: 'user', content: [{ type: 'text', text: checkPrompt(subjects) }, { type: 'image_url', image_url: { url } }] }], undefined, signal))
    if (!answer || !Array.isArray(answer.lines)) return null
    const lines = answer.lines.filter((line): line is string => typeof line === 'string')
    return { text: textFaults(expected, lines), subject: subjectFaults(subjects, answer.shows, scene) }
  } catch (error) {
    if (signal?.aborted) throw error
    console.error('[template] slide tidak bisa dicek:', describeError(error))
    return null
  }
}

/** What the log keeps of an image: its prompt and size, and which input images went along or were left out. */
export const imageLog = (image: DrawnImage) => ({
  bytes: image.bytes.length,
  prompt: image.prompt,
  sent: image.sent,
  skipped: image.skipped,
  marks: image.marks.marks,
  ...(image.check ? { check: image.check } : {}),
})

/** Owner-facing text for anything an image request throws. */
export function imageErrorMessage(error: unknown): string {
  if (error instanceof PhotoAreaMissing) return 'Foto aslimu belum bisa dipasang di slide ini. Coba lagi.'
  if (error instanceof SlideImageError) return 'Gambar dari layanan AI tidak bisa dibaca. Coba lagi.'
  if (error instanceof RouterApiError && (error.status === 200 || error.status === 400)) {
    return PICTURE_REFUSED
  }
  return aiErrorMessage(error)
}
