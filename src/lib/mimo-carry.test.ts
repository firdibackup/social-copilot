import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { carryToMimo, joinCarried, leaveTopic, takeForMimo, takeLeftTopic, topicOwner } from './mimo-carry'

function storage(): Storage {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  } as Storage
}
const blocked = () => { throw new Error('blocked') }

beforeEach(() => { vi.stubGlobal('window', { sessionStorage: storage() }) })
afterEach(() => { vi.unstubAllGlobals() })

describe('carryToMimo', () => {
  it('hands the text to Mimo once, and keeps the topic for the way back', () => {
    carryToMimo('u:a', 'cari 10 ide konten')
    expect(takeForMimo('u:a')).toBe('cari 10 ide konten')
    expect(takeForMimo('u:a')).toBeNull()
    expect(takeLeftTopic('u:a')).toBe('cari 10 ide konten')
    expect(takeLeftTopic('u:a')).toBeNull()
  })

  it('shows nothing to another user or Instagram account, and nothing for an empty box', () => {
    carryToMimo('u:a', 'rahasia')
    expect(takeForMimo('u:b')).toBeNull()
    carryToMimo('u:b', '  ')
    expect(takeForMimo('u:b')).toBeNull()
  })

  it('carries the newest text', () => {
    carryToMimo('u:a', 'lama')
    carryToMimo('u:a', 'baru')
    expect(takeForMimo('u:a')).toBe('baru')
  })

  it('still works where the browser blocks storage', () => {
    vi.stubGlobal('window', { get sessionStorage() { return blocked() } })
    carryToMimo('u:a', 'kasih ide dong')
    expect(takeForMimo('u:a')).toBe('kasih ide dong')
    expect(takeForMimo('u:a')).toBeNull()
    expect(takeLeftTopic('u:a')).toBe('kasih ide dong')
  })
})

describe('leaveTopic', () => {
  it('keeps what was typed through an Instagram login, which changes the account', () => {
    leaveTopic(topicOwner('u:pra-u'), 'menu baru')
    expect(takeLeftTopic('lain:17841')).toBeNull()
    expect(takeLeftTopic('u:17841')).toBe('menu baru')
    expect(takeLeftTopic('u:17841')).toBeNull()
  })
})

describe('joinCarried', () => {
  it('never throws away what already waits in the box', () => {
    expect(joinCarried('', 'kasih ide')).toBe('kasih ide')
    expect(joinCarried('halo Mimo\n', 'kasih ide')).toBe('halo Mimo\nkasih ide')
    expect(joinCarried('tolong kasih ide ya', 'kasih ide')).toBe('tolong kasih ide ya')
  })
})
