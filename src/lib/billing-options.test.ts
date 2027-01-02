import { describe, expect, it } from 'vitest'
import { aiTemplateCost, contentCost, formatCreditShare, formatRupiah, magicLayerUnits, OBJECT_SPLIT_UNITS, TASK_CREDITS, usedPercent } from './billing-options'

describe('TASK_CREDITS', () => {
  it('makes Mimo free: its chat, research and summary rows only count toward the daily limits', () => {
    expect(TASK_CREDITS.chat).toBe(0)
    expect(TASK_CREDITS.deep_search).toBe(0)
    expect(TASK_CREDITS.chat_summary).toBe(0)
    expect(TASK_CREDITS.content_script).toBe(3)
  })
})

describe('magic layer units', () => {
  it('prices Lapisan ajaib at 3 units, 5 with the object, and the editor\'s Pisahkan objek at 4', () => {
    expect(magicLayerUnits(false)).toBe(3)
    expect(magicLayerUnits(true)).toBe(5)
    expect(OBJECT_SPLIT_UNITS).toBe(4)
    expect(TASK_CREDITS.magic_layers * magicLayerUnits(false)).toBe(30)
    expect(TASK_CREDITS.magic_layers * OBJECT_SPLIT_UNITS).toBe(40)
  })
})

describe('contentCost', () => {
  it('charges the caption and plan once plus 20 credits for every slide image', () => {
    expect(contentCost(1)).toBe(23)
    expect(contentCost(3)).toBe(63)
    expect(contentCost(5)).toBe(103)
    expect(contentCost(10)).toBe(203)
  })
})

describe('aiTemplateCost', () => {
  it('charges a template with AI photos half a Desain AI post of the same length, rounded up', () => {
    expect(aiTemplateCost(1)).toBe(12)
    expect(aiTemplateCost(5)).toBe(52)
    expect(aiTemplateCost(10)).toBe(102)
  })
})

describe('usedPercent', () => {
  it('rounds down, so 100% means the credits are truly spent', () => {
    expect(usedPercent(0, 10_000)).toBe(0)
    expect(usedPercent(99, 10_000)).toBe(0)
    expect(usedPercent(100, 10_000)).toBe(1)
    expect(usedPercent(9_999, 10_000)).toBe(99)
    expect(usedPercent(10_000, 10_000)).toBe(100)
  })

  it.each([
    [2_900, 29],
    [5_700, 57],
    [5_800, 58],
  ])('stays exact where dividing first loses a percent to floating point: %i credits', (used, percent) => {
    expect(usedPercent(used, 10_000)).toBe(percent)
  })

  it('caps at 100 when more than the period allows was used', () => {
    expect(usedPercent(15_000, 10_000)).toBe(100)
  })

  it('stays at 0 when credits given back leave less than nothing used', () => {
    expect(usedPercent(-500, 10_000)).toBe(0)
  })

  it('follows the plan it is given', () => {
    expect(usedPercent(500, 1_000)).toBe(50)
  })
})

describe('formatCreditShare', () => {
  it('shows a cost as a share of the period with an id-ID decimal comma', () => {
    expect(formatCreditShare(103, 10_000)).toBe('1%')
    expect(formatCreditShare(23, 10_000)).toBe('0,2%')
    expect(formatCreditShare(2_030, 10_000)).toBe('20,3%')
  })

  it('leaves out a zero decimal', () => {
    expect(formatCreditShare(200, 10_000)).toBe('2%')
  })

  it('never shows a real cost as 0%', () => {
    expect(formatCreditShare(2, 10_000)).toBe('0,1%')
    expect(formatCreditShare(0, 10_000)).toBe('0%')
  })
})

describe('formatRupiah', () => {
  it('formats whole rupiah in id-ID, with a no-break space after Rp', () => {
    expect(formatRupiah(99_000)).toBe('Rp 99.000')
  })
})
