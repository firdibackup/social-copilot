import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GeminiVpsBusy, requestGeminiVps, takeGeminiTurn } from './gemini-vps'

describe('takeGeminiTurn', () => {
  it('lets one request in at a time, in order, and gives up on a wait that runs too long', async () => {
    const order: string[] = []
    const endFirst = await takeGeminiTurn(1_000)
    const second = takeGeminiTurn(1_000).then((end) => {
      order.push('second')
      return end
    })
    // Gives up while the first still runs; its place must not hold back the third.
    await expect(takeGeminiTurn(20)).rejects.toBeInstanceOf(GeminiVpsBusy)
    const third = takeGeminiTurn(1_000).then((end) => {
      order.push('third')
      return end
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(order).toEqual([])
    endFirst()
    const endSecond = await second
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toEqual(['second'])
    endSecond()
    ;(await third)()
    expect(order).toEqual(['second', 'third'])
  })
})

describe('requestGeminiVps', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('keeps the turn until the server answers, even after the caller stopped waiting', async () => {
    const events: string[] = []
    let count = 0
    const server = createServer((request, response) => {
      const id = ++count
      events.push(`mulai ${id}`)
      request.resume()
      setTimeout(() => {
        events.push(`selesai ${id}`)
        response.setHeader('content-type', 'application/json')
        response.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: `gambar${id}` } }] } }] }))
      }, id === 1 ? 300 : 10)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    vi.stubEnv('GEMINI_VPS_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    vi.stubEnv('GEMINI_VPS_KEY', 'uji')
    try {
      const request = { prompt: 'kopi', size: '1024x1024', images: [] }
      const first = requestGeminiVps(request, '1:1', { signal: AbortSignal.timeout(50) })
      await expect(first).rejects.toBeDefined()
      const second = await requestGeminiVps(request, '1:1')
      expect(second).toBe('gambar2')
      expect(events).toEqual(['mulai 1', 'selesai 1', 'mulai 2', 'selesai 2'])
    } finally {
      server.close()
    }
  })
})
