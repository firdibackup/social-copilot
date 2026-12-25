import { describe, expect, it } from 'vitest'
import { GeminiVpsBusy, takeGeminiTurn } from './gemini-vps'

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
