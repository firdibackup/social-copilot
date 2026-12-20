import { describe, expect, it } from 'vitest'
import { isSameOrigin } from './same-origin'

const request = (headers: Record<string, string>) => new Request('https://localhost:3000/api/x', { method: 'POST', headers })

describe('isSameOrigin', () => {
  it('follows the Host header behind a reverse proxy', () => {
    expect(isSameOrigin(request({ host: 'carousely.ai.id', origin: 'https://carousely.ai.id' }))).toBe(true)
  })
  it('refuses another site, an opaque origin and a missing one', () => {
    expect(isSameOrigin(request({ host: 'carousely.ai.id', origin: 'https://evil.example' }))).toBe(false)
    expect(isSameOrigin(request({ host: 'carousely.ai.id', origin: 'null' }))).toBe(false)
    expect(isSameOrigin(request({ host: 'carousely.ai.id' }))).toBe(false)
  })
})
