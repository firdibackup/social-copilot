import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hasTikTokSignature, parseTikTokEvent } from './tiktok-dm'

const SECRET = 'business-secret'
const NOW = Date.parse('2027-01-13T03:00:00Z')
const seconds = Math.floor(NOW / 1000)
const sign = (body: string, time = seconds, secret = SECRET) =>
  `t=${time},s=${createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')}`

const event = (name: string, content: Record<string, unknown>) => ({
  event: name,
  user_openid: 'toko-open-id',
  content: JSON.stringify(content),
})
const incoming = {
  message_id: 'm1',
  conversation_id: 'c1',
  unique_identifier: 'pembeli',
  from: 'rina.kopi',
  to: 'kopisenja',
  timestamp: NOW,
  type: 'text',
  text: { body: 'masih ada?' },
}

describe('hasTikTokSignature', () => {
  it('takes only the app secret over exactly this body', () => {
    expect(hasTikTokSignature('{"a":1}', sign('{"a":1}'), SECRET, NOW)).toBe(true)
    expect(hasTikTokSignature('{"a":2}', sign('{"a":1}'), SECRET, NOW)).toBe(false)
    expect(hasTikTokSignature('{"a":1}', sign('{"a":1}', seconds, 'lain'), SECRET, NOW)).toBe(false)
  })

  it('refuses a replay older than five minutes and a header it cannot read', () => {
    expect(hasTikTokSignature('{}', sign('{}', seconds - 301), SECRET, NOW)).toBe(false)
    for (const header of [null, '', 't=,s=', 't=abc,s=00', `t=${seconds}`]) {
      expect(hasTikTokSignature('{}', header, SECRET, NOW)).toBe(false)
    }
  })
})

describe('parseTikTokEvent', () => {
  it('reads a message from the customer and one the account sent as the same person', () => {
    expect(parseTikTokEvent(event('im_receive_msg', incoming))).toEqual({
      openId: 'toko-open-id',
      kind: 'message',
      message: {
        mid: 'm1',
        personId: 'pembeli',
        threadId: 'c1',
        username: 'rina.kopi',
        fromCustomer: true,
        text: 'masih ada?',
        sentAt: new Date(NOW),
      },
    })
    expect(parseTikTokEvent(event('im_send_msg', { ...incoming, from: 'kopisenja', to: 'rina.kopi' }))).toMatchObject({
      message: { personId: 'pembeli', username: 'rina.kopi', fromCustomer: false },
    })
  })

  it('keeps a photo as a message without words', () => {
    expect(parseTikTokEvent(event('im_receive_msg', { ...incoming, type: 'image', text: undefined }))).toMatchObject({
      message: { mid: 'm1', text: null },
    })
  })

  it('reads a comment that shows interest in buying', () => {
    const comment = { comment_id: 'k1', unique_identifier: 'pembeli', from: 'rina.kopi', comment_text: 'berapa harganya?' }
    expect(parseTikTokEvent(event('im_receive_high_intent_comment', comment))).toEqual({
      openId: 'toko-open-id',
      kind: 'comment',
      comment: { id: 'k1', personId: 'pembeli', username: 'rina.kopi', text: 'berapa harganya?' },
    })
  })

  it('ignores reactions, other events and payloads it cannot read', () => {
    expect(parseTikTokEvent(event('im_receive_msg', { ...incoming, type: 'reaction' }))).toBeNull()
    expect(parseTikTokEvent(event('im_mark_read_msg', incoming))).toBeNull()
    expect(parseTikTokEvent(event('im_receive_msg', { ...incoming, conversation_id: undefined }))).toBeNull()
    expect(parseTikTokEvent({ event: 'im_receive_msg', user_openid: 'x', content: '{rusak' })).toBeNull()
    expect(parseTikTokEvent(null)).toBeNull()
  })
})
