import { expect, it } from 'vitest'
import { EMPTY_RULE, forPlatform, type AutoDmRuleInput } from '@/lib/auto-dm-rules'
import { previewReducer, startPreview, type PreviewAction, type PreviewState } from './flow'

const rule: AutoDmRuleInput = {
  ...EMPTY_RULE,
  keywords: ['MAU'],
  openerText: 'Mau linknya?',
  openerButton: 'Kirim linknya',
  followGate: true,
  followText: 'Follow dulu',
  followButton: 'Sudah follow',
  mainText: 'Ini linknya',
}

const play = (state: PreviewState, ...actions: PreviewAction[]) => actions.reduce(previewReducer, state)
const answer: PreviewAction = { type: 'answer', rule }
const write = (text: string): PreviewAction => ({ type: 'send', text, rule })
const parts = (state: PreviewState) => state.entries.flatMap((entry) => (entry.from === 'account' ? [entry.part] : []))

it('answers every "Sudah follow", and the main message once they follow', () => {
  const waiting = play(startPreview('comment', false), { type: 'comment' }, answer, { type: 'openDm' })
  const tapFollow: PreviewAction = { type: 'tap', button: 'follow' }
  const tapped = play(waiting, { type: 'tap', button: 'opener' }, answer, tapFollow, answer, tapFollow, answer)
  expect(parts(tapped)).toEqual(['opener', 'follow', 'notFollowed', 'notFollowed'])
  expect(parts(play(tapped, { type: 'setFollows', follows: true }, write('sudah'), answer)).at(-1)).toBe('main')
})

it('answers the typed keyword with the DM trigger off only while the flow is unfinished, as the runner does', () => {
  const fresh = play(startPreview('comment', true), { type: 'openDm' }, write('MAU'))
  expect(fresh).toMatchObject({ pending: null, note: 'ignored' })

  const waiting = play(startPreview('comment', true), { type: 'comment' }, answer, { type: 'openDm' }, write('MAU'))
  expect(waiting.pending).toBe('keyword')

  const done = play(waiting, answer, { type: 'tap', button: 'opener' }, answer)
  expect(parts(done).at(-1)).toBe('main')
  expect(play(done, write('MAU'))).toMatchObject({ pending: null, note: 'ignored' })
})

it('goes straight to the message on TikTok, from a comment and from a DM with the keyword', () => {
  const tiktok = forPlatform({ ...rule, platform: 'tiktok', dmTrigger: true })
  const reply: PreviewAction = { type: 'answer', rule: tiktok }
  const commented = play(startPreview('comment', false), { type: 'comment' }, reply)
  expect(parts(commented)).toEqual(['main'])
  expect(parts(play(startPreview('comment', false), { type: 'openDm' }, { type: 'send', text: 'MAU', rule: tiktok }, reply))).toEqual(['main'])
})
