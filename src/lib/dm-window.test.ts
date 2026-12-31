import { describe, expect, it } from 'vitest'

import { isReplyWindowOpen, type Conversation } from './dm'

const wrote = new Date('2026-12-31T01:00:00Z')
const after = (hours: number) => new Date(wrote.getTime() + hours * 60 * 60 * 1000)
const chat = (platform: Conversation['platform'], lastIncomingAt: Date | null = wrote) =>
  ({ platform, lastIncomingAt }) as Conversation

describe('isReplyWindowOpen', () => {
  it('closes 24 hours after the customer wrote on Instagram', () => {
    expect(isReplyWindowOpen(chat('instagram'), after(23.9))).toBe(true)
    expect(isReplyWindowOpen(chat('instagram'), after(24))).toBe(false)
  })

  it('closes 48 hours after the customer wrote on TikTok', () => {
    expect(isReplyWindowOpen(chat('tiktok'), after(47.9))).toBe(true)
    expect(isReplyWindowOpen(chat('tiktok'), after(48))).toBe(false)
  })

  it('stays closed while the customer never wrote', () => {
    expect(isReplyWindowOpen(chat('tiktok', null), wrote)).toBe(false)
  })
})
