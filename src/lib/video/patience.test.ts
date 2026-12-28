import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Patience } from './patience'

describe('Patience', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const patience = (ms: number, controller = new AbortController(), onWait = vi.fn()) => ({ it: new Patience(Date.now() + ms, controller.signal, onWait), controller, onWait })

  it('waits longer after every refusal, at least what was asked, and starts over after an answer', () => {
    const { it: service } = patience(600_000)
    expect([service.refused(), service.refused(), service.refused(), service.refused(), service.refused()]).toEqual([10_000, 20_000, 40_000, 60_000, 60_000])
    expect(service.refused(90_000)).toBe(90_000)
    expect(service.failing).toBe(true)
    service.answered()
    expect([service.failing, service.refused(5000)]).toEqual([false, 10_000])
  })

  it('never waits past its end', async () => {
    const { it: service, onWait } = patience(30_000)
    expect(await service.sit(30_000)).toBe(false)
    expect(onWait).not.toHaveBeenCalled()
    const waited = service.sit(20_000)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await waited).toBe(true)
    expect(onWait).toHaveBeenCalledTimes(1)
    expect([service.leftMs, await service.sit(5000, Date.now() + 1000)]).toEqual([10_000, false])
  })

  it('stops waiting when the job is cancelled', async () => {
    const { it: service, controller } = patience(600_000)
    const waited = expect(service.sit(60_000)).rejects.toThrow('batal')
    controller.abort(new Error('batal'))
    await waited
  })
})
