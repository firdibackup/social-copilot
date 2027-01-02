import type { ChatTarget, ChatTurn } from './buat-chat-options'
import type { ScriptSlide } from './script-options'

/** What Mimo's panel in Buat suggests to ask. A chip shows a short name; the whole request is in `editor.mimoChat.ask`. */

export const SCRIPT_TOPICS = ['opening', 'content', 'tone', 'closing', 'picture'] as const
export type ScriptTopic = (typeof SCRIPT_TOPICS)[number]

/** At most this many at a time, so the panel stays as tall whatever is open. */
export const SHOWN = 4

const TOPIC_ASKS = {
  opening: ['threeHooks', 'warning', 'curious', 'hookNumber', 'myth'],
  content: ['shorter', 'example', 'noRepeat', 'keepSwiping'],
  tone: ['casual', 'firm', 'story', 'plainWords'],
  closing: ['askSave', 'askComment', 'askShare', 'askDm'],
  picture: ['fillPictures', 'varied', 'realScene', 'closeUp', 'peopleAtWork'],
} as const
const SLIDE_ASKS = ['slideShorter', 'slideExample', 'slidePlain', 'slideCasual'] as const
const PICTURE_ASKS = ['pictureBright', 'pictureClose', 'pictureAngle', 'pictureNoPeople'] as const
// For a picture that isn't described yet: there is nothing to change, so these write it.
const EMPTY_PICTURE_ASKS = ['pictureFill', 'pictureReal', 'pictureDetail', 'picturePeople'] as const
const POST_ASKS = ['captionHook', 'captionShorter', 'captionInvite', 'slidePicture'] as const
const REEL_ASKS = ['captionHook', 'captionShorter', 'captionInvite', 'captionTags'] as const

export type MimoAsk = (typeof TOPIC_ASKS)[ScriptTopic][number] | (typeof SLIDE_ASKS | typeof PICTURE_ASKS | typeof EMPTY_PICTURE_ASKS | typeof POST_ASKS | typeof REEL_ASKS)[number]

const hasPicture = (slide: ScriptSlide) => Boolean(slide.visual?.trim())

/** One topic's suggestions for this script; one that the script gives no ground for is left out. */
export function topicAsks(topic: ScriptTopic, slides: readonly ScriptSlide[]): MimoAsk[] {
  const fits: Partial<Record<MimoAsk, boolean>> = {
    // Only a number the slides already hold: otherwise Mimo could only invent one.
    hookNumber: slides.slice(1).some((slide) => /\d/.test(`${slide.title}\n${slide.body}`)),
    fillPictures: slides.some((slide) => !hasPicture(slide)),
  }
  return TOPIC_ASKS[topic].filter((ask) => fits[ask] !== false).slice(0, SHOWN)
}

/** The suggestions for the slide or picture the owner touched: the first slide is the hook, the last one the call to action. */
export function targetAsks({ slide, part }: ChatTarget, slides: readonly ScriptSlide[]): MimoAsk[] {
  if (part === 'picture') return [...(slides[slide] && hasPicture(slides[slide]) ? PICTURE_ASKS : EMPTY_PICTURE_ASKS)]
  if (slide === 0) return topicAsks('opening', slides)
  return slide === slides.length - 1 ? topicAsks('closing', slides) : [...SLIDE_ASKS]
}

export const captionAsks = (mode: 'post' | 'reel'): MimoAsk[] => [...(mode === 'post' ? POST_ASKS : REEL_ASKS)]

/** The numbers of the options in Mimo's last words, e.g. three hooks to choose from; none once one was used. */
export function offeredOptions(turns: readonly ChatTurn[]): number[] {
  const last = turns.at(-1)
  if (last?.from !== 'mimo' || last.slides || last.caption) return []
  const numbers = [...last.text.matchAll(/^\s*(\d)[.)]\s+\S/gm)].map((match) => Number(match[1]))
  return numbers.length > 1 && numbers.length < SHOWN && numbers.every((number, index) => number === index + 1) ? numbers : []
}
