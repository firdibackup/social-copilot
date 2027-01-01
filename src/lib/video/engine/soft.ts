/**
 * A box with the roundest corners a project can hold is not drawn as a box but as a soft shade across the frame,
 * the way news reels darken the picture behind their words. It is the same box setting: the owner turns it off,
 * or changes its colour and strength, where every box is changed. No box made elsewhere comes near this radius.
 */
import type { Bubble, TextStyle } from '../doc'

export const SOFT_RADIUS = 0.5

export const isSoft = (box: TextStyle['box']): boolean => !!box && !box.shape && box.radius >= SOFT_RADIUS

/**
 * The two strengths the app sets itself (a title's, and the subtitles'). In a box without the `auto` mark one of them
 * means automatic; projects from before the mark have no other sign.
 */
const AUTO = [0.68, 0.7]

/** Whether a credit of this style is kept to one line: on a shade, or bare with an outline. */
export const keepsOneLine = (style: Pick<TextStyle, 'box' | 'stroke'>): boolean => isSoft(style.box) || (!style.box && !!style.stroke)

/** Whether a box is on. One switched off is kept at no strength, so it comes back as the kind it was. */
export const boxShown = (box: TextStyle['box']): boolean => !!box && box.opacity > 0

/** Whether a shade follows the picture behind the words, `measure.ts`; else it is drawn at the strength the owner chose. */
export const isAutoShade = (box: TextStyle['box']): boolean =>
  !!box && isSoft(box) && boxShown(box) && (box.auto ?? AUTO.some((opacity) => Math.abs(box.opacity - opacity) < 0.001))

/** What the switch for the automatic strength stores. */
export const setAutoShade = (box: NonNullable<TextStyle['box']>, auto: boolean): TextStyle['box'] => ({ ...box, opacity: auto ? 0.7 : box.opacity, auto })

/** What a box looks like, for the owner to choose from. */
export type BoxForm = 'plain' | 'soft' | Bubble
export const boxForm = (box: NonNullable<TextStyle['box']>): BoxForm => box.shape ?? (isSoft(box) ? 'soft' : 'plain')

/** The corners a plain box starts with. */
export const PLAIN_RADIUS = 0.016

/** The box in another form, in the colour it has. */
export function reformBox({ color, opacity, radius }: NonNullable<TextStyle['box']>, form: BoxForm): NonNullable<TextStyle['box']> {
  if (form === 'soft') return { ...softBox(0.7), color, auto: true }
  if (form === 'plain') return { color, opacity, radius: radius < SOFT_RADIUS ? radius : PLAIN_RADIUS, auto: false }
  return { color, opacity, radius, auto: false, shape: form }
}

/** What the box switch stores. On brings a plain box the first time, later the kind that was switched off. */
export function switchBox(box: TextStyle['box'], on: boolean): TextStyle['box'] {
  if (!on) return box && { ...box, opacity: 0 }
  if (!box) return { color: '#0b0b12', opacity: 0.8, radius: PLAIN_RADIUS }
  if (boxShown(box)) return box
  return isSoft(box) ? { ...softBox(0.7), color: box.color } : { ...box, opacity: 0.8 }
}

/** A soft shade at its default strength follows the picture (`isAutoShade`). */
export const softBox = (opacity = 0.68): NonNullable<TextStyle['box']> => ({ color: '#0b0b12', opacity, radius: SOFT_RADIUS })
