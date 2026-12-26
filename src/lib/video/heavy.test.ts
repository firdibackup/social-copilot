import { expect, it } from 'vitest'
import { heavy } from './heavy'

it('lets one heavy job work at a time, and a failed or cancelled one holds nobody back', async () => {
  let busy = 0
  const log: string[] = []
  const work = (name: string, fail = false) => async () => {
    expect(++busy).toBe(1)
    await new Promise((done) => setTimeout(done, 5))
    busy--
    log.push(name)
    if (fail) throw new Error(name)
    return name
  }
  const { signal } = new AbortController()
  const jobs = [heavy(signal, work('a', true)), heavy(AbortSignal.abort(), work('batal')), heavy(signal, work('b')), heavy(signal, work('c'))]
  expect((await Promise.allSettled(jobs)).map((job) => job.status)).toEqual(['rejected', 'rejected', 'fulfilled', 'fulfilled'])
  expect(log).toEqual(['a', 'b', 'c'])
})
