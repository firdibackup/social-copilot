import { describe, expect, it } from 'vitest'
import { tiktokOptionsError, type TikTokCreator } from './tiktok-options'

const creator: TikTokCreator = { nickname: 'Kopi Senja', username: 'kopisenja', privacyOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'], commentDisabled: true, duetDisabled: true, stitchDisabled: false, maxVideoSeconds: 600 }
const options = { title: '', privacy: 'PUBLIC_TO_EVERYONE' as unknown, allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: false, brandContent: false, isAigc: false }

describe('tiktokOptionsError', () => {
  it.each([
    [{}, null],
    [{ title: 'x'.repeat(91) }, 'title_too_long'],
    [{ privacy: '' }, 'privacy_missing'],
    [{ privacy: 'MUTUAL_FOLLOW_FRIENDS' }, 'privacy_not_allowed'],
    [{ privacy: 'SELF_ONLY', brandContent: true }, 'branded_private'],
    [{ privacy: 'SELF_ONLY', brandOrganic: true }, null],
    [{ allowComment: true }, 'comment_disabled'],
    [{ allowDuet: true }, 'duet_disabled'],
    [{ allowStitch: true }, null],
  ])('%o gives %s', (change, expected) => {
    expect(tiktokOptionsError({ ...options, ...change }, creator)).toBe(expected)
  })
})
