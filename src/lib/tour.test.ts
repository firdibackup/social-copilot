import { describe, expect, it } from 'vitest'
import { centredTourSteps, tourPlacement, visibleTourSteps, waitForTargets } from './tour'

const VIEW = { width: 1440, height: 900 }
const CARD = { width: 460, height: 260 }

describe('tourPlacement', () => {
  it('waits for the card to be measured, and centres a step without a highlight', () => {
    expect(tourPlacement(null, { width: 0, height: 0 }, VIEW)).toBeNull()
    expect(tourPlacement(null, CARD, VIEW)).toEqual({ top: 320, left: 490 })
  })

  it('puts the card right of a sidebar menu, vertically centred on it but on screen', () => {
    expect(tourPlacement({ top: 200, left: 10, width: 220, height: 44 }, CARD, VIEW)).toEqual({ top: 92, left: 248 })
    expect(tourPlacement({ top: 860, left: 10, width: 220, height: 30 }, CARD, VIEW)).toEqual({ top: 624, left: 248 })
  })

  it('puts it below something in the page, above when there is no room below', () => {
    expect(tourPlacement({ top: 100, left: 700, width: 200, height: 40 }, CARD, VIEW)).toEqual({ top: 158, left: 570 })
    expect(tourPlacement({ top: 700, left: 700, width: 200, height: 40 }, CARD, VIEW)).toEqual({ top: 422, left: 570 })
  })

  it('never leaves the screen on a narrow window', () => {
    const place = tourPlacement({ top: 300, left: 5, width: 380, height: 300 }, { width: 358, height: 300 }, { width: 390, height: 844 })!
    expect(place.left).toBeGreaterThanOrEqual(16)
    expect(place.left + 358).toBeLessThanOrEqual(390 - 16)
    expect(place.top + 300).toBeLessThanOrEqual(844 - 16)
  })
})

describe('visibleTourSteps', () => {
  it('drops steps whose element is not on screen and keeps the centred ones', () => {
    const steps = [{ target: '' }, { target: 'nav-buat' }, { target: 'nav-analitik' }, { target: '' }]
    expect(visibleTourSteps(steps, (target) => target === 'nav-buat')).toEqual([{ target: '' }, { target: 'nav-buat' }, { target: '' }])
  })

  it('keeps a step with a picture when its element is not on screen yet', () => {
    const steps = [{ target: 'logo', image: 'a/1.png' }, { target: 'kepadatan' }]
    expect(visibleTourSteps(steps, () => false)).toEqual([{ target: 'logo', image: 'a/1.png' }])
  })
})

describe('centredTourSteps', () => {
  it('moves only the steps without a picture to the middle, so a picture step still points at its element', () => {
    const steps = [{ target: '' }, { target: 'brand-tab', image: 'b/tab.png' }, { target: 'brand-simpan' }]
    expect(centredTourSteps(steps)).toEqual([{ target: '' }, { target: 'brand-tab', image: 'b/tab.png' }, { target: '' }])
  })
})

describe('waitForTargets', () => {
  it('waits while nothing showed, up to the limit', () => {
    expect(waitForTargets(0, 3, 1000, null, 5000)).toBe(true)
    expect(waitForTargets(0, 3, 5000, null, 5000)).toBe(false)
  })

  it('starts at once when every element is there', () => {
    expect(waitForTargets(3, 3, 0, 0, 5000)).toBe(false)
  })

  it('waits only briefly for the rest once some showed, so a phone without the side menu is not kept waiting', () => {
    expect(waitForTargets(2, 9, 400, 200, 5000)).toBe(true)
    expect(waitForTargets(2, 9, 900, 700, 5000)).toBe(false)
  })
})
