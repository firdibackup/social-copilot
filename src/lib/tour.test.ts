import { describe, expect, it } from 'vitest'
import { centredTourSteps, guidedThisVisit, noteGuide, phoneCallout, phoneSheet, remainingTourSteps, scrollIntoBand, tourBeak, tourHole, tourKeys, tourPlacement, visibleShare, visibleTourSteps, VISIT_MS, waitForTargets, waitsForTarget } from './tour'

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

  it('stays on screen while the element is still below it (Brand step 7 put the card at y 984 on a 900 px screen)', () => {
    expect(tourPlacement({ top: 1500, left: 300, width: 1000, height: 600 }, { width: 460, height: 500 }, VIEW)).toEqual({ top: 200, left: 490 })
    expect(tourPlacement({ top: -900, left: 300, width: 1000, height: 600 }, { width: 460, height: 500 }, VIEW)).toEqual({ top: 200, left: 490 })
  })

  it('starts a card taller than the screen at its top', () => {
    expect(tourPlacement({ top: 100, left: 700, width: 200, height: 40 }, { width: 460, height: 1000 }, VIEW)!.top).toBe(16)
  })
})

describe('phone sheet', () => {
  const PHONE = 844
  const SHEET = 520

  it('measures how much of the highlight shows above the sheet', () => {
    expect(visibleShare({ top: 400, left: 0, width: 300, height: 100 }, { top: 0, bottom: PHONE - SHEET })).toBe(0)
    expect(visibleShare({ top: 274, left: 0, width: 300, height: 100 }, { top: 0, bottom: PHONE - SHEET })).toBe(0.5)
  })

  it('scrolls a short element to the middle of the room above the sheet, a tall one to its top', () => {
    const band = { top: 64, bottom: PHONE - SHEET - 12 }
    expect(scrollIntoBand({ top: 600, left: 0, width: 300, height: 100 }, band)).toBe(600 - 138)
    expect(scrollIntoBand({ top: 600, left: 0, width: 300, height: 900 }, band)).toBe(600 - 64)
  })

  it('scrolls the element above the sheet, or puts the sheet on top when the column cannot scroll it there', () => {
    const column = { top: 155, bottom: 780, scrollTop: 400, maxScroll: 2000 }
    // Room above the sheet: 155+12 to 324-12; a 100 px field scrolls into its middle (top at 189.5).
    expect(phoneSheet({ top: 600, left: 0, width: 300, height: 100 }, column, PHONE, SHEET)).toEqual({ side: 'bottom', by: 600 - 189.5 })
    // A DOMRect, whose fields are getters: the Aset upload box near the end of a short page goes under a top sheet.
    const box = Object.create({ get top() { return 632 }, get left() { return 16 }, get width() { return 343 }, get height() { return 156 } })
    expect(phoneSheet(box, { top: 161, bottom: 788, scrollTop: 56, maxScroll: 222 }, PHONE, 498)).toEqual({ side: 'top', by: 67 })
    // Brand's save bar, stuck to the bottom of the column: nothing to scroll, the sheet goes on top.
    expect(phoneSheet({ top: 700, left: 0, width: 300, height: 56 }, { ...column, scrollTop: 2000 }, PHONE, SHEET).side).toBe('top')
  })
})

describe('phoneCallout', () => {
  const button = { top: 721, left: 108, width: 259, height: 48 }

  it('puts the card right beside the element, on the side the sheet chose', () => {
    expect(phoneCallout(button, 'top', 245, 844)).toBe(721 - 18 - 245)
    expect(phoneCallout({ ...button, top: 266 }, 'bottom', 245, 844)).toBe(266 + 48 + 18)
  })

  it('stays a sheet without an element, or when the card does not fit beside it', () => {
    expect(phoneCallout(null, 'bottom', 245, 844)).toBeNull()
    expect(phoneCallout({ ...button, top: 63, height: 530 }, 'bottom', 261, 844)).toBeNull()
    expect(phoneCallout({ ...button, top: 200 }, 'top', 245, 844)).toBeNull()
  })
})

describe('tourBeak', () => {
  const card = { top: 300, left: 500, width: 368, height: 260 }

  it('sits on the edge that faces the element, in front of it', () => {
    expect(tourBeak({ top: 232, left: 600, width: 100, height: 50 }, card)).toEqual({ top: 300, left: 650 })
    expect(tourBeak({ top: 578, left: 600, width: 100, height: 50 }, card)).toEqual({ top: 560, left: 650 })
    expect(tourBeak({ top: 340, left: 382, width: 100, height: 50 }, card)).toEqual({ top: 365, left: 500 })
    expect(tourBeak({ top: 340, left: 886, width: 100, height: 50 }, card)).toEqual({ top: 365, left: 868 })
  })

  it('stays clear of the rounded corners when the card was pushed aside', () => {
    expect(tourBeak({ top: 232, left: 490, width: 30, height: 50 }, card)).toEqual({ top: 300, left: 530 })
  })

  it('is left out when the card is not beside the element', () => {
    expect(tourBeak(null, card)).toBeNull()
    expect(tourBeak({ top: 20, left: 600, width: 100, height: 50 }, card)).toBeNull()
    expect(tourBeak({ top: 320, left: 520, width: 100, height: 50 }, card)).toBeNull()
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

describe('a step with a fallback (no sidebar on a phone)', () => {
  const steps = [{ target: 'nav-buat' }, { target: 'nav-analitik', fallback: '' }, { target: 'instagram', fallback: 'nav-pengaturan' }]

  it('stays when its element is not on screen, and the tour does not wait for it', () => {
    expect(visibleTourSteps(steps, (target) => target === 'nav-buat')).toEqual(steps)
    expect(steps.filter(waitsForTarget)).toEqual([{ target: 'nav-buat' }])
  })

  it('keeps its target when the page has none of its elements', () => {
    expect(centredTourSteps(steps, () => false)).toEqual([{ target: '' }, steps[1], steps[2]])
  })
})

describe('an optional step (the template choice, gone while Desain AI is on)', () => {
  const steps = [{ target: 'tulis-topik' }, { target: 'desain', fallback: '' }, { target: 'desain-template', optional: true }, { target: 'pratinjau', fallback: '' }]
  const without = steps.filter((step) => !step.optional)
  const all = () => true
  const noTemplate = (target: string) => target !== 'desain-template'

  it('counts only with its element, and the tour does not wait for it', () => {
    expect(visibleTourSteps(steps, all)).toEqual(steps)
    expect(visibleTourSteps(steps, noTemplate)).toEqual(without)
    expect(steps.filter(waitsForTarget)).toEqual([{ target: 'tulis-topik' }])
    expect(centredTourSteps(steps, () => false)).toEqual([{ target: '' }, without[1], without[2]])
  })

  it('leaves a running tour when its element goes before its turn, not after', () => {
    expect(remainingTourSteps(steps, steps[0], all)).toBe(steps)
    expect(remainingTourSteps(steps, steps[0], noTemplate)).toEqual(without)
    expect(remainingTourSteps(steps, steps[3], noTemplate)).toBe(steps)
  })
})

describe('tourHole', () => {
  it('keeps an element at the screen edge whole, and pads one in the middle', () => {
    expect(tourHole({ top: 782, left: 0, width: 63, height: 56 }, 6, 390)).toEqual({ top: 776, left: 0, width: 69, height: 68 })
    expect(tourHole({ top: 10, left: 340, width: 50, height: 20 }, 6, 390)).toEqual({ top: 4, left: 334, width: 56, height: 32 })
    expect(tourHole({ top: 10, left: 100, width: 50, height: 20 }, 6, 0)).toEqual({ top: 4, left: 94, width: 62, height: 32 })
  })
})

describe('tourKeys', () => {
  const storage = (entries: Record<string, string>) => {
    const map = new Map(Object.entries(entries))
    return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key) }
  }

  it('keeps each account apart, so a new sign-up on the same browser still gets the app tour', () => {
    const device = storage({ 'carousely.tour.v1:old': '1' })
    const keys = tourKeys(device, 'new')
    expect(keys).toEqual({ done: 'carousely.tour.v1:new', pages: 'carousely.tour.pages.v1:new' })
    expect(device.getItem(keys.done)).toBeNull()
  })

  it('moves what the device saw before to the first account opened, once', () => {
    const device = storage({ 'carousely.tour.v1': '1', 'carousely.tour.pages.v1': '["buat-konten"]' })
    tourKeys(device, 'owner')
    expect(Object.fromEntries(device.map)).toEqual({ 'carousely.tour.v1:owner': '1', 'carousely.tour.pages.v1:owner': '["buat-konten"]' })
    tourKeys(device, 'new')
    expect(device.getItem('carousely.tour.v1:new')).toBeNull()
  })
})

describe('centredTourSteps', () => {
  it('moves only the steps without a picture to the middle, so a picture step still points at its element', () => {
    const steps = [{ target: '' }, { target: 'brand-tab', image: 'b/tab.png' }, { target: 'brand-simpan' }]
    expect(centredTourSteps(steps, () => false)).toEqual([{ target: '' }, { target: 'brand-tab', image: 'b/tab.png' }, { target: '' }])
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

describe('guidedThisVisit', () => {
  const memory = () => {
    const held = new Map<string, string>()
    return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) }
  }

  it('lets one guide through per visit, and the next one on a later visit', () => {
    const storage = memory()
    expect(guidedThisVisit(storage, 'a', 1000)).toBe(false)
    noteGuide(storage, 'a', 1000)
    expect(guidedThisVisit(storage, 'a', 1000 + VISIT_MS - 1)).toBe(true)
    expect(guidedThisVisit(storage, 'a', 1000 + VISIT_MS + 1)).toBe(false)
    expect(guidedThisVisit(storage, 'b', 1001)).toBe(false)
  })
})
