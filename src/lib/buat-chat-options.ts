import { isObject } from './content-basics'
import { isUuid } from './params'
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
}

const words = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')
const slideList = (value: unknown): ScriptSlide[] => (Array.isArray(value) ? value : []).slice(0, 10).filter(isObject).map((slide) => {
  const visual = words(slide.visual, 1000)
  return { label: words(slide.label, 200), title: words(slide.title, 2000), body: words(slide.body, 4000), ...(visual && { visual, ...(slide.visualAsked === true && { visualAsked: true as const }) }) }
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

/** Mimo's slides with the owner's mark on every picture that reads differently than before; the others keep theirs. */
export function markAsked(before: readonly ScriptSlide[], after: readonly ScriptSlide[]): ScriptSlide[] {
  const old = new Map(before.map((slide) => [slide.visual?.trim(), slide.visualAsked]))
  return after.map(({ label, title, body, visual }) => ({
    label, title, body,
    ...(visual && { visual }),
    ...(visual && (!old.has(visual.trim()) || old.get(visual.trim())) && { visualAsked: true as const }),
  }))
}
