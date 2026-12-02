import { describe, expect, it } from 'vitest'
import { isPageNumber, layoutZone, marksClearanceRule, marksForSlide, numberText, packMarks, readMarks, type TemplateMark } from './mark-options'

describe('readMarks', () => {
  it('keeps one mark of each kind at an edge, reading the AI\'s words for a zone', () => {
    expect(readMarks([
      { kind: 'number', at: 'Top-Right', format: 'fraction' },
      { kind: 'number', at: 'bottom-left' },
      { kind: 'handle', position: 'bottom' },
      { kind: 'arrow', at: 'middle-right' },
      { kind: 'logo', at: 'top-left' },
      { kind: 'progress', at: 'top-centre' },
      'rusak',
    ])).toEqual([
      { kind: 'number', at: 'top-right', format: 'fraction' },
      { kind: 'handle', at: 'bottom-center' },
      { kind: 'progress', at: 'top-center' },
    ])
    expect(readMarks([{ kind: 'number', at: 'top-left', format: 'roman' }])).toEqual([{ kind: 'number', at: 'top-left', format: 'padded' }])
    expect(readMarks([{ kind: 'number', at: 'top-right', size: 'large' }, { kind: 'progress', at: 'bottom-center', size: 'large' }, { kind: 'arrow', at: 'bottom-right', size: 'huge' }])).toEqual([
      { kind: 'number', at: 'top-right', format: 'padded', size: 'large' },
      { kind: 'progress', at: 'bottom-center' },
      { kind: 'arrow', at: 'bottom-right' },
    ])
    expect(readMarks(null)).toEqual([])
  })

  it('drops a number that is not a page counter, like a year or a hashtag', () => {
    expect(readMarks([{ kind: 'number', at: 'top-right', text: '#2027' }])).toEqual([])
    expect(readMarks([{ kind: 'number', at: 'top-right', format: 'fraction', text: '01 of 05' }])).toEqual([{ kind: 'number', at: 'top-right', format: 'fraction' }])
    expect(['01', '3/5', '01 of 05', 'Page 2', 'Hal. 3'].every(isPageNumber)).toBe(true)
    expect(['#2027', '2027', 'Rp25', 'No. 12', 'Vol 3'].some(isPageNumber)).toBe(false)
  })
})

describe('a slide\'s marks', () => {
  const marks: TemplateMark[] = [{ kind: 'handle', at: 'bottom-left' }, { kind: 'number', at: 'top-right', format: 'padded' }, { kind: 'arrow', at: 'bottom-right' }, { kind: 'progress', at: 'top-left' }]

  it('leaves out the logo\'s place, a handle without a username, and numbers outside a carousel', () => {
    expect(marksForSlide(marks, { index: 2, count: 5 }, 'bottom-right', 'kopi')).toEqual(marks.filter((mark) => mark.kind !== 'arrow'))
    expect(marksForSlide(marks, null, null, null)).toEqual([])
  })

  it('puts a swipe arrow only where there is a next slide', () => {
    expect(marksForSlide(marks, { index: 4, count: 5 }, null, null).map((mark) => mark.kind)).toEqual(['number', 'arrow', 'progress'])
    expect(marksForSlide(marks, { index: 5, count: 5 }, null, null).map((mark) => mark.kind)).toEqual(['number', 'progress'])
  })

  it('gives every slide of a pack the details any of its templates has, each template\'s own place first', () => {
    // Green Minimal: the cover was read with an arrow, the CTA with a number, the inner slide with neither.
    const cover: TemplateMark[] = [{ kind: 'arrow', at: 'bottom-right' }]
    const cta: TemplateMark[] = [{ kind: 'number', at: 'top-right', format: 'padded' }, { kind: 'arrow', at: 'bottom-left' }]
    expect(packMarks([], [cover, cta])).toEqual([{ kind: 'arrow', at: 'bottom-right' }, { kind: 'number', at: 'top-right', format: 'padded' }])
    expect(packMarks(cta, [cover])).toEqual(cta)
  })

  it('writes the number as the template does', () => {
    expect(numberText('padded', 3, 5)).toBe('03')
    expect(numberText('fraction', 3, 5)).toBe('3/5')
    expect(numberText('plain', 3, 5)).toBe('3')
  })

  it('tells the model where they go and not to draw them', () => {
    expect(marksClearanceRule([])).toBe('')
    expect(marksClearanceRule([{ kind: 'arrow', at: 'bottom-right' }])).toContain('a swipe arrow in the bottom right corner')
  })
})

describe('layoutZone', () => {
  const slide = { width: 1000, height: 1250 }

  it('lays marks side by side from the corner, level on one line', () => {
    expect(layoutZone(slide, 'bottom-right', [{ width: 100, height: 40 }, { width: 60, height: 20 }], 10)).toEqual([
      { left: 780, top: 1160, width: 100, height: 40 },
      { left: 890, top: 1170, width: 60, height: 20 },
    ])
    expect(layoutZone(slide, 'top-left', [{ width: 100, height: 40 }], 10)).toEqual([{ left: 50, top: 50, width: 100, height: 40 }])
    expect(layoutZone(slide, 'top-center', [{ width: 200, height: 10 }], 10)).toEqual([{ left: 400, top: 50, width: 200, height: 10 }])
  })
})
