/** Where the app tour's card goes; pure, for ProductTour and its tests. */
export interface TourRect {
  top: number
  left: number
  width: number
  height: number
}

/**
 * Steps whose element is on screen; a step without a target (a card in the middle) always stays, and so does a step
 * with a picture: it still explains without its element (e.g. Story before there is a post), so the card shows in the
 * middle when the element isn't there by its turn, and points at it when it is.
 */
export function visibleTourSteps<T extends { target: string; image?: string }>(steps: T[], onScreen: (target: string) => boolean): T[] {
  return steps.filter((step) => step.target === '' || step.image || onScreen(step.target))
}

/**
 * None of the page's pointed elements is there (an empty state, or another tab): those cards explain in the middle. A
 * step with a picture keeps its target, looked up on its turn like in visibleTourSteps.
 */
export function centredTourSteps<T extends { target: string; image?: string }>(steps: T[]): T[] {
  return steps.map((step) => (step.image ? step : { ...step, target: '' }))
}

const MARGIN = 16
const GAP = 18

/**
 * The card's top-left beside the highlighted hole, never off screen: to the right of something in the left third
 * (the sidebar's menus stay readable), otherwise below, then above, then the other sides; centred without a hole.
 * Null until the card has been measured.
 */
export function tourPlacement(
  hole: TourRect | null,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
): { top: number; left: number } | null {
  if (card.width === 0 || viewport.width === 0) return null
  const clampLeft = (left: number) => Math.min(Math.max(left, MARGIN), viewport.width - card.width - MARGIN)
  const clampTop = (top: number) => Math.min(Math.max(top, MARGIN), viewport.height - card.height - MARGIN)
  if (!hole) return { top: clampTop((viewport.height - card.height) / 2), left: clampLeft((viewport.width - card.width) / 2) }
  const right = hole.left + hole.width
  const bottom = hole.top + hole.height
  const middleY = clampTop(hole.top + hole.height / 2 - card.height / 2)
  const middleX = clampLeft(hole.left + hole.width / 2 - card.width / 2)
  const sides = {
    right: right + GAP + card.width <= viewport.width - MARGIN && { top: middleY, left: right + GAP },
    below: bottom + GAP + card.height <= viewport.height - MARGIN && { top: bottom + GAP, left: middleX },
    above: hole.top - GAP - card.height >= MARGIN && { top: hole.top - GAP - card.height, left: middleX },
    left: hole.left - GAP - card.width >= MARGIN && { top: middleY, left: hole.left - GAP - card.width },
  }
  const order = right < viewport.width / 3 ? (['right', 'below', 'above', 'left'] as const) : (['below', 'above', 'right', 'left'] as const)
  for (const side of order) if (sides[side]) return sides[side]
  // Nowhere beside it fits: the bottom of the screen, over whatever is there.
  return { top: viewport.height - card.height - MARGIN, left: middleX }
}
