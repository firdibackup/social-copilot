import { isObject } from './content-basics'
import { isUuid } from './params'
import { readScriptPhotos } from './slide-photos'
import { scriptHeadline, type ScriptSlide } from './script-check'

/** The chat with Mimo beside a carousel in Buat, as the page and its route (buat-chat.ts) share it. */

export const CHAT_MESSAGE_MAX = 1000
const TURNS_MAX = 20
/** As long as the slide edit takes (INSTRUCTION_MAX_LENGTH). */
export const SLIDE_WISH_MAX = 500

/** What Mimo proposes for a finished slide. It costs a slide edit, so the owner presses the button. */
export interface SlideWish {
  /** The slide's picture when it was proposed: the order may change before the button is pressed. */
  assetId: string
  instruction: string
  /** It was asked with an image attached, which goes along. */
  image?: boolean
  sent?: boolean
}

/** What the owner touched before asking: a slide, or only its picture. By index. */
export interface ChatTarget { slide: number; part: 'slide' | 'picture' }

export interface ChatTurn {
  from: 'owner' | 'mimo'
  text: string
  target?: ChatTarget
  /** Asked with a picture attached, or answered from one. */
  picture?: boolean
  /** The script before and after Mimo's change. */
  slides?: { before: ScriptSlide[]; after: ScriptSlide[] }
  /** The same for a finished post's caption. */
  caption?: { before: string; after: string }
  wishes?: SlideWish[]
  /** Numbers and names nobody gave Mimo, for the owner to check. */
  unsure?: string[]
}

export interface ChatAnswer {
  reply: string
  slides: ScriptSlide[] | null
  caption: string | null
  wishes: SlideWish[]
  unsure: string[]
  /** It was answered with the owner's picture in sight: what nobody wrote may stand in that picture. */
  picture?: boolean
}

const words = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')
const slideList = (value: unknown): ScriptSlide[] => (Array.isArray(value) ? value : []).slice(0, 10).filter(isObject).map((slide) => {
  const visual = words(slide.visual, 1000)
  const photos = readScriptPhotos(slide.photos)
  return { label: words(slide.label, 200), title: words(slide.title, 2000), body: words(slide.body, 4000), ...(visual && { visual, ...(slide.visualAsked === true && { visualAsked: true as const }) }), ...(photos && { photos }) }
})

export const readTarget = (value: unknown): ChatTarget | null =>
  isObject(value) && Number.isInteger(value.slide) && Number(value.slide) >= 0 && Number(value.slide) < 10 && (value.part === 'slide' || value.part === 'picture')
    ? { slide: Number(value.slide), part: value.part } : null

/** The turns the browser kept, or the ones it sends along: read as data, never trusted to have the right shape. */
export function readChatTurns(value: unknown): ChatTurn[] {
  return (Array.isArray(value) ? value : []).slice(-TURNS_MAX).filter(isObject).flatMap((one): ChatTurn[] => {
    if (one.from !== 'owner' && one.from !== 'mimo') return []
    const unsure = (Array.isArray(one.unsure) ? one.unsure : []).filter((word) => typeof word === 'string').slice(0, 12)
    const wishes = (Array.isArray(one.wishes) ? one.wishes : []).filter(isObject).slice(0, 10).flatMap((wish): SlideWish[] => isUuid(wish.assetId)
      ? [{ assetId: wish.assetId, instruction: words(wish.instruction, SLIDE_WISH_MAX), ...(wish.image === true && { image: true }), ...(wish.sent === true && { sent: true }) }] : [])
    const target = readTarget(one.target)
    return [{
      from: one.from,
      text: words(one.text, CHAT_MESSAGE_MAX * 2),
      ...(target && { target }),
      ...(one.picture === true && { picture: true }),
      ...(isObject(one.slides) && { slides: { before: slideList(one.slides.before), after: slideList(one.slides.after) } }),
      ...(isObject(one.caption) && { caption: { before: words(one.caption.before, 4000), after: words(one.caption.after, 4000) } }),
      ...(wishes.length > 0 && { wishes }),
      ...(unsure.length > 0 && { unsure }),
    }]
  })
}

/** One slide as it reads, for telling two versions apart whatever their keys. */
const slideText = (slide: ScriptSlide) => `${scriptHeadline(slide).trim()}\n\n${(slide.visual ?? '').trim()}`
export const sameSlides = (a: readonly ScriptSlide[], b: readonly ScriptSlide[]) =>
  a.length === b.length && a.every((slide, index) => slideText(slide) === slideText(b[index]))

/** The slides of `after` that read differently than before, by index; a slide that only moved isn't one. */
export function changedSlides(before: readonly ScriptSlide[], after: readonly ScriptSlide[]): Set<number> {
  const old = new Set(before.map(slideText))
  return new Set(after.flatMap((slide, index) => (old.has(slideText(slide)) ? [] : [index])))
}

type SlideList = readonly ScriptSlide[]
const SLIDE_FIELDS = ['label', 'title', 'body', 'visual'] as const
const sameField = (a: ScriptSlide, b: ScriptSlide, field: (typeof SLIDE_FIELDS)[number]) => (a[field] ?? '').trim() === (b[field] ?? '').trim()
const samePhotos = (a: ScriptSlide, b: ScriptSlide) => JSON.stringify(a.photos) === JSON.stringify(b.photos)

const PICTURE_WORD = /\b(gambar|foto|ilustrasi|visual|aset|pictures?|photos?|images?|illustrations?)(nya)?\b/i
const CHANGE_WORD = /\w*(ganti|ubah|tukar|sesuai|cocok|selaras)\w*|\b(chang|swap|replac|updat|adjust|match)\w*/i
const ADMITS = /petunjuk|masih|tetap|belum|tidak|tombol|\?|\bnote\b|instruction|still|stays?|not\b|n't|button/i

/**
 * Mimo's words about slides whose photos stayed: a sentence that says the picture was changed goes, and the truth comes
 * instead. Its changes reach the text and the picture's note only; the photo is the owner's to swap.
 */
export function honestReply(reply: string, before: readonly ScriptSlide[], after: readonly ScriptSlide[], locale: 'id' | 'en'): string {
  const changed = [...changedSlides(before, after)]
  if (before.length !== after.length || changed.length === 0) return reply
  if (!changed.every((index) => after[index].photos?.list.length && samePhotos(before[index], after[index]))) return reply
  const sentences = reply.split(/(?<=[.!?])\s+/)
  const honest = sentences.filter((sentence) => !PICTURE_WORD.test(sentence) || !CHANGE_WORD.test(sentence) || ADMITS.test(sentence))
  if (honest.length === sentences.length) return reply
  const numbers = changed.map((index) => index + 1).join(', ')
  const words = changed.some((index) => !sameField(before[index], after[index], 'title') || !sameField(before[index], after[index], 'body'))
  const did = locale === 'en'
    ? `I changed the ${words ? 'text' : 'picture note'} of slide ${numbers}.`
    : `${words ? 'Teks' : 'Petunjuk gambar'} slide ${numbers} sudah kuubah.`
  return [...(honest.length > 0 ? honest : [did]), locale === 'en' ? 'The photo is still the same.' : 'Fotonya masih sama.'].join(' ')
}

/** The photos of `other` in `slide`, unless the owner picked others since `from`. */
function takePhotos(slide: ScriptSlide, from: ScriptSlide, to: ScriptSlide, other: ScriptSlide): ScriptSlide {
  if (samePhotos(from, to) || (slide.photos?.by === 'owner' && !samePhotos(slide, from))) return slide
  const next = { ...slide }
  delete next.photos
  return { ...next, ...(other.photos && { photos: other.photos }) }
}

/** A field of `other` in `slide`; the picture's mark goes along with the picture. */
function takeField(slide: ScriptSlide, other: ScriptSlide, field: (typeof SLIDE_FIELDS)[number]): ScriptSlide {
  if (field !== 'visual') return { ...slide, [field]: other[field] }
  const next = { ...slide }
  delete next.visual
  delete next.visualAsked
  return { ...next, ...(other.visual && { visual: other.visual }), ...(other.visualAsked && { visualAsked: true as const }) }
}

/**
 * `now` with only what differs between `from` and `to` put back to `to`, as `fill` reads it: what the owner typed in
 * the other parts stays. Slides the owner added at the end stay too. After other changes to the number of slides
 * nothing lines up anymore, and it is `fill` as a whole.
 */
export function swapSlides(now: SlideList, from: SlideList, to: SlideList, fill: SlideList = to): ScriptSlide[] {
  if (fill.length !== to.length) return [...fill]
  if (from.length === to.length) {
    if (now.length < from.length) return [...fill]
    return now.map((slide, index) => (index < to.length
      ? takePhotos(
        SLIDE_FIELDS.filter((field) => !sameField(from[index], to[index], field)).reduce((next, field) => takeField(next, fill[index], field), slide),
        from[index], to[index], fill[index],
      ) : slide))
  }
  if (now.length !== from.length) return [...fill]
  // Slides were added or taken out: those that read the same in both versions are the ones on the page.
  const used = new Set<number>()
  return to.map((slide, index) => {
    const at = from.findIndex((other, place) => !used.has(place) && slideText(other) === slideText(slide))
    if (at < 0) return fill[index]
    used.add(at)
    return now[at]
  })
}

/** Whether Mimo's change is out of the slides, whatever the owner typed elsewhere. */
export function changeUndone(now: SlideList, before: SlideList, after: SlideList): boolean {
  if (before.length !== after.length) return now.length === before.length
  return now.length >= before.length && before.every((slide, index) =>
    SLIDE_FIELDS.every((field) => sameField(slide, after[index], field) || sameField(slide, now[index], field)))
}

/**
 * Mimo's slides with the owner's mark on every picture that reads differently than before; the others keep theirs.
 * Mimo writes text, so the photos come from before too: of the slide that reads the same, or has the same picture or
 * title, or stands in the same place.
 */
export function markAsked(before: readonly ScriptSlide[], after: readonly ScriptSlide[]): ScriptSlide[] {
  const old = new Map(before.map((slide) => [slide.visual?.trim(), slide.visualAsked]))
  const from = new Map<number, number>()
  const pair = (same: (a: ScriptSlide, b: ScriptSlide, at: number, place: number) => boolean) => after.forEach((slide, index) => {
    if (from.has(index)) return
    const taken = new Set(from.values())
    const place = before.findIndex((other, at) => !taken.has(at) && same(slide, other, index, at))
    if (place >= 0) from.set(index, place)
  })
  pair((a, b) => slideText(a) === slideText(b))
  pair((a, b) => !!a.visual?.trim() && a.visual.trim() === b.visual?.trim())
  pair((a, b) => !!a.title.trim() && a.title.trim() === b.title.trim())
  if (before.length === after.length) pair((_, __, index, at) => index === at)
  return after.map(({ label, title, body, visual }, index) => {
    const photos = before[from.get(index) ?? -1]?.photos
    return {
      label, title, body,
      ...(visual && { visual }),
      ...(visual && (!old.has(visual.trim()) || old.get(visual.trim())) && { visualAsked: true as const }),
      ...(photos && { photos }),
    }
  })
}
