import { describe, expect, it } from 'vitest'
import { tiktokOptionsError, type TikTokCreator } from './tiktok-options'

const creator: TikTokCreator = { nickname: 'Kopi Senja', username: 'kopisenja', privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'], commentDisabled: true }
const options = { title: '', privacy: 'PUBLIC_TO_EVERYONE' as unknown, allowComment: false, brandOrganic: false, brandContent: false, isAigc: false }

describe('tiktokOptionsError', () => {
  it.each([
    [{}, null],
    [{ title: 'x'.repeat(91) }, 'title_too_long'],
    [{ privacy: '' }, 'privacy_missing'],
    [{ privacy: 'MUTUAL_FOLLOW_FRIENDS' }, 'privacy_not_allowed'],
    [{ privacy: 'SELF_ONLY', brandContent: true }, 'branded_private'],
    [{ privacy: 'SELF_ONLY', brandOrganic: true }, null],
    [{ allowComment: true }, 'comment_disabled'],
  ])('%o gives %s', (change, expected) => {
    expect(tiktokOptionsError({ ...options, ...change }, creator)).toBe(expected)
  })
})
