/**
 * A box with the roundest corners a project can hold is not drawn as a box but as a soft shade across the frame,
 * the way news reels darken the picture behind their words. It is the same box setting: the owner turns it off,
 * or changes its colour and strength, where every box is changed. No box made elsewhere comes near this radius.
 */
import type { TextStyle } from '../doc'

export const SOFT_RADIUS = 0.5

export const isSoft = (box: TextStyle['box']): boolean => !!box && box.radius >= SOFT_RADIUS

/**
 * The two strengths the app sets itself (a title's, and the subtitles'): a shade at one of them follows the picture
 * behind the words, `measure.ts`. Any other strength is the owner's own and is drawn as it is.
 */
const AUTO = [0.68, 0.7]

export const isAutoShade = (box: TextStyle['box']): boolean => isSoft(box) && AUTO.some((opacity) => Math.abs(box!.opacity - opacity) < 0.001)

/** Whether a box is on. One switched off is kept at no strength, so it comes back as the kind it was. */
export const boxShown = (box: TextStyle['box']): boolean => !!box && box.opacity > 0

/** What the box switch stores. On brings the shade, unless the box the owner switched off was a hard one. */
export function switchBox(box: TextStyle['box'], on: boolean): TextStyle['box'] {
  if (!on) return box && { ...box, opacity: 0 }
  if (!box) return softBox(0.7)
  return boxShown(box) ? box : { ...box, opacity: isSoft(box) ? 0.7 : 0.8 }
}

/** A soft shade at its default strength follows the picture (`isAutoShade`). */
export const softBox = (opacity = 0.68): NonNullable<TextStyle['box']> => ({ color: '#0b0b12', opacity, radius: SOFT_RADIUS })
