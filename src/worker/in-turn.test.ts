import { describe, expect, it } from 'vitest'
import { inTurn } from './in-turn'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('inTurn', () => {
  it('looks once at a time for all slots, and hands waiting jobs to every free slot', async () => {
    const jobs: string[] = []
    let looking = 0
    let most = 0
    let stopped = false
    const next = inTurn(async () => {
      most = Math.max(most, ++looking)
      await tick()
      looking--
      return jobs.shift() ?? null
    }, tick, () => stopped)
    const slots = [next(), next(), next()]
    await tick()
    jobs.push('a', 'b')
    expect(await Promise.all(slots.slice(0, 2))).toEqual(['a', 'b'])
    expect(most).toBe(1)
    stopped = true
    expect(await slots[2]).toBeNull()
  })

  it('gives a failed look to one slot and lets the next one look', async () => {
    let calls = 0
    const next = inTurn(async () => {
      if (++calls === 1) throw new Error('database')
      return 'job'
    }, tick, () => false)
    const [first, second] = await Promise.allSettled([next(), next()])
    expect(first.status).toBe('rejected')
    expect(second).toEqual({ status: 'fulfilled', value: 'job' })
  })
})
