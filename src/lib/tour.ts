/** Where the app tour's card goes; pure, for ProductTour and its tests. */
export interface TourRect {
  top: number
  left: number
  width: number
  height: number
}

type PointedStep = { target: string; image?: string; fallback?: string; optional?: boolean }

/** A step that stays without its element: it explains in the middle (a picture), or points elsewhere (a fallback). */
const keepsWithout = (step: PointedStep) => Boolean(step.image) || step.fallback !== undefined

/**
 * Steps whose element is on screen; a step without a target (a card in the middle) always stays, and so does a step
 * with a picture or a fallback: it still explains without its element (e.g. Story before there is a post, Analitik on
 * a phone without the sidebar), so the card points at the fallback or shows in the middle when the element isn't
 * there by its turn, and points at it when it is.
 */
export function visibleTourSteps<T extends PointedStep>(steps: T[], onScreen: (target: string) => boolean): T[] {
  return steps.filter((step) => step.target === '' || keepsWithout(step) || onScreen(step.target))
}

/** The steps a starting tour waits for: those that need their own element to be there. */
export const waitsForTarget = (step: PointedStep) => step.target !== '' && !keepsWithout(step) && !step.optional

/**
 * None of the page's pointed elements is there (an empty state, or another tab): those cards explain in the middle. A
 * step with a picture or a fallback keeps its target, looked up on its turn like in visibleTourSteps. An optional one
 * is about its element only: without it, it goes.
 */
export function centredTourSteps<T extends PointedStep>(steps: T[], onScreen: (target: string) => boolean): T[] {
  return steps.filter((step) => !step.optional || onScreen(step.target)).map((step) => (keepsWithout(step) || step.optional ? step : { ...step, target: '' }))
}

/** The running tour's steps without the optional ones still to come whose element left the screen (the same array when none did). */
export function remainingTourSteps<T extends PointedStep>(steps: T[], current: T, onScreen: (target: string) => boolean): T[] {
  const at = steps.indexOf(current)
  const kept = steps.filter((step, i) => i <= at || !step.optional || onScreen(step.target))
  return kept.length === steps.length ? steps : kept
}

/** Before they were per account: what the device had seen of the tours, adopted by the first account opened on it. */
const LEGACY_TOUR_KEYS = { done: 'carousely.tour.v1', pages: 'carousely.tour.pages.v1' } as const

/**
 * Where one account's seen tours are kept on this device: the app tour done, and the page tours seen. Per account, so
 * a new sign-up on a browser where someone already took the tour still gets the app tour on its first login. What the
 * device saw before is moved to the first account that opens here (the one that saw it, as a rule), not shown again.
 */
export function tourKeys(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, userId: string): { done: string; pages: string } {
  const keys = { done: `${LEGACY_TOUR_KEYS.done}:${userId}`, pages: `${LEGACY_TOUR_KEYS.pages}:${userId}` }
  for (const name of ['done', 'pages'] as const) {
    const old = storage.getItem(LEGACY_TOUR_KEYS[name])
    if (old === null) continue
    if (storage.getItem(keys[name]) === null) storage.setItem(keys[name], old)
    storage.removeItem(LEGACY_TOUR_KEYS[name])
  }
  return keys
}

/** A visit ends after this long, as in web statistics: the next guide that opens by itself waits for the next one. */
export const VISIT_MS = 30 * 60_000

const visitKey = (userId: string) => `carousely:panduan-terakhir:${userId}`

/**
 * One guide per visit (QA, 2 Jan 2027: a first visit stacked the welcome video and two tours). Whatever guide opens is
 * noted here, in every tab; true while the visit already had one. What the owner asks for (the menu, Panduan, a link)
 * never waits for it.
 */
export function guidedThisVisit(storage: Pick<Storage, 'getItem'>, userId: string, now: number): boolean {
  const ago = now - Number(storage.getItem(visitKey(userId)) ?? NaN)
  return ago >= 0 && ago < VISIT_MS
}

export const noteGuide = (storage: Pick<Storage, 'setItem'>, userId: string, now: number) => storage.setItem(visitKey(userId), String(now))

/**
 * The highlighted hole: the element with a margin around it, kept inside the screen's sides so an element at the edge
 * (Kalender, first in a phone's bottom bar) keeps its whole outline. A viewport not measured yet (0) doesn't clip.
 */
export function tourHole(rect: TourRect, margin: number, viewportWidth: number): TourRect {
  const left = Math.max(0, rect.left - margin)
  const right = viewportWidth > 0 ? Math.min(viewportWidth, rect.left + rect.width + margin) : rect.left + rect.width + margin
  return { top: rect.top - margin, left, width: right - left, height: rect.height + margin * 2 }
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
  // MARGIN wins over the far edge: a card taller than the screen starts at its top (and scrolls inside).
  const clampLeft = (left: number) => Math.max(MARGIN, Math.min(left, viewport.width - card.width - MARGIN))
  const clampTop = (top: number) => Math.max(MARGIN, Math.min(top, viewport.height - card.height - MARGIN))
  const centred = { top: clampTop((viewport.height - card.height) / 2), left: clampLeft((viewport.width - card.width) / 2) }
  // An element still off screen (its page scrolling to it, or pushed down by something loading above it): a side
  // "above" it would be below the screen's edge, so the card waits in the middle until it is measured in view.
  if (!hole || hole.top >= viewport.height || hole.top + hole.height <= 0) return centred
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
  for (const side of order) {
    const place = sides[side]
    if (place) return { top: clampTop(place.top), left: clampLeft(place.left) }
  }
  // Nowhere beside it fits: the bottom of the screen, over whatever is there.
  return { top: clampTop(viewport.height - card.height - MARGIN), left: middleX }
}

/**
 * A phone's card as a callout right beside the highlighted hole, on the side phoneSheet chose: its top. Null when it
 * doesn't fit there (a tall element, a card with a picture): then it stays a sheet at that edge of the screen.
 */
export function phoneCallout(hole: TourRect | null, side: 'bottom' | 'top', cardHeight: number, viewportHeight: number): number | null {
  if (!hole || cardHeight === 0) return null
  const top = side === 'top' ? hole.top - GAP - cardHeight : hole.top + hole.height + GAP
  return top >= MARGIN && top + cardHeight <= viewportHeight - MARGIN ? top : null
}

/** How far the card's beak stays from its rounded corners. */
const BEAK_INSET = 30

/**
 * The middle of the card's beak, on the card's edge that faces the hole and in front of what they share, so it points
 * at the element also when the card was pushed aside by the screen's edge. Null when the card isn't beside the hole.
 */
export function tourBeak(hole: TourRect | null, card: TourRect): { top: number; left: number } | null {
  if (!hole) return null
  const shared = (from: number, size: number, cardFrom: number, cardSize: number) => {
    const start = Math.max(from, cardFrom)
    const end = Math.min(from + size, cardFrom + cardSize)
    return end <= start ? null : Math.max(cardFrom + BEAK_INSET, Math.min((start + end) / 2, cardFrom + cardSize - BEAK_INSET))
  }
  const beside = (distance: number) => distance >= 0 && distance <= GAP + 1
  const below = beside(card.top - hole.top - hole.height)
  if (below || beside(hole.top - card.top - card.height)) {
    const left = shared(hole.left, hole.width, card.left, card.width)
    return left === null ? null : { top: below ? card.top : card.top + card.height, left }
  }
  const after = beside(card.left - hole.left - hole.width)
  if (after || beside(hole.left - card.left - card.width)) {
    const top = shared(hole.top, hole.height, card.top, card.height)
    return top === null ? null : { top, left: after ? card.left : card.left + card.width }
  }
  return null
}

/** A horizontal strip of the screen, e.g. what a phone's bottom sheet leaves above it. */
export interface TourBand {
  top: number
  bottom: number
}

/** How much of the element's height shows inside the band, 0 to 1. */
export function visibleShare(rect: TourRect, band: TourBand): number {
  if (rect.height <= 0) return 0
  return Math.max(0, Math.min(rect.top + rect.height, band.bottom) - Math.max(rect.top, band.top)) / rect.height
}

/** How far to scroll so the element sits in the band: centred when it fits, its top at the band's top when it doesn't. */
export function scrollIntoBand(rect: TourRect, band: TourBand): number {
  const room = band.bottom - band.top
  return rect.top - (rect.height <= room ? band.top + (room - rect.height) / 2 : band.top)
}

/** The page's scrolling column: where it shows on screen and how far it can still scroll. */
export interface TourColumn {
  top: number
  bottom: number
  scrollTop: number
  maxScroll: number
}

/**
 * Where a phone's sheet goes and how far the element's column scrolls: of the sheet at the bottom (the element in the
 * room above it) and at the top (the element below it), the one that shows more of the element, the bottom on a tie.
 * The column can only scroll so far, so a bar stuck to the bottom of the page, or the end of a page, takes the top.
 */
export function phoneSheet(rect: TourRect, column: TourColumn, viewportHeight: number, sheetHeight: number): { side: 'bottom' | 'top'; by: number } {
  const bands = {
    bottom: { top: column.top + 12, bottom: Math.min(column.bottom, viewportHeight - sheetHeight) - 12 },
    top: { top: Math.max(column.top, sheetHeight) + 12, bottom: column.bottom - 12 },
  }
  const [below, above] = (['bottom', 'top'] as const).map((side) => {
    const band = bands[side]
    const by = Math.min(Math.max(scrollIntoBand(rect, band), -column.scrollTop), column.maxScroll - column.scrollTop)
    // Field by field: a DOMRect's are getters, which a spread drops.
    return { side, by, seen: visibleShare({ top: rect.top - by, left: rect.left, width: rect.width, height: rect.height }, band) }
  })
  const best = above.seen > below.seen ? above : below
  return { side: best.side, by: best.by }
}

/** How long a tour still waits once some of its page's elements (not the menus around it) showed: the rest stream in with them. */
export const TARGET_SETTLE_MS = 600

/**
 * Whether a starting tour keeps waiting for its page's elements: until all are there, for at most maxWait, and only
 * TARGET_SETTLE_MS after the first one showed, so an element that is never there (a choice a new account doesn't have
 * yet) doesn't hold the card back for seconds.
 */
export function waitForTargets(pointed: number, wanted: number, waitedMs: number, sinceFirstMs: number | null, maxWaitMs: number): boolean {
  if (pointed >= wanted || waitedMs >= maxWaitMs) return false
  return sinceFirstMs === null || sinceFirstMs < TARGET_SETTLE_MS
}
