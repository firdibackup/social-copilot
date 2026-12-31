import { describe, expect, it } from 'vitest'
import {
  EMPTY_RULE,
  keywordRule,
  normalizeRule,
  matchesText,
  needsFollowCheck,
  nextDm,
  parseRuleInput,
  pickRule,
  pickVariation,
  postbackPayload,
  ruleIdFromPayload,
  ruleProblem,
  tappedRule,
  toRuleInput,
  type AnswerKind,
  type AutoDmRule,
  type AutoDmRuleInput,
  type PersonRun,
  type RunStep,
} from './auto-dm-rules'

const RULE_ID = '00000000-0000-4000-8000-000000000001'

const input = (overrides: Partial<AutoDmRuleInput> = {}): AutoDmRuleInput => ({
  ...EMPTY_RULE,
  name: 'Link ebook',
  keywords: ['MAU'],
  openerText: 'Mau linknya? Tekan tombol di bawah 👇',
  openerButton: 'Kirim linknya',
  mainText: 'Ini linknya: https://contoh.id/ebook',
  ...overrides,
})

const rule = (overrides: Partial<AutoDmRule> = {}): AutoDmRule => ({
  ...input(),
  id: RULE_ID,
  isActive: true,
  createdAt: new Date('2026-10-19T01:00:00Z'),
  ...overrides,
})

describe('matchesText', () => {
  it('matches any keyword regardless of case', () => {
    expect(matchesText(rule({ keywords: ['MAU', 'LINK'] }), 'boleh minta link dong')).toBe(true)
    expect(matchesText(rule({ keywords: ['MAU'] }), 'Mau kak!')).toBe(true)
  })

  it('needs a whole word unless the owner turned that off', () => {
    expect(matchesText(rule({ keywords: ['link'] }), 'linknya mana?')).toBe(false)
    expect(matchesText(rule({ keywords: ['link'], wholeWord: false }), 'linknya mana?')).toBe(true)
  })

  it('treats emoji and punctuation as word edges', () => {
    expect(matchesText(rule({ keywords: ['MAU'] }), '🔥MAU🔥')).toBe(true)
    expect(matchesText(rule({ keywords: ['MAU'] }), 'mau.')).toBe(true)
    expect(matchesText(rule({ keywords: ['MAU'] }), 'maumu')).toBe(false)
  })

  it('reads keywords literally, not as patterns', () => {
    expect(matchesText(rule({ keywords: ['a.b'] }), 'axb')).toBe(false)
    expect(matchesText(rule({ keywords: ['a.b'] }), 'kode a.b ya')).toBe(true)
  })

  it('matches every text in "kata apa pun" mode', () => {
    expect(matchesText(rule({ matchAny: true, keywords: [] }), 'keren banget')).toBe(true)
  })
})

describe('pickRule', () => {
  const all = rule({ id: 'all', keywords: ['MAU'] })
  const one = rule({ id: 'one', scope: 'one', mediaId: '111', keywords: ['MAU'] })
  const any = rule({ id: 'any', scope: 'one', mediaId: '111', matchAny: true })

  it('prefers a rule of the post over one of every post, and keywords over any comment', () => {
    expect(pickRule([all, any, one], { mediaId: '111', text: 'MAU' })?.id).toBe('one')
    expect(pickRule([all, any], { mediaId: '111', text: 'MAU' })?.id).toBe('any')
    expect(pickRule([all, any], { mediaId: '111', text: 'bagus' })?.id).toBe('any')
  })

  it('ignores rules of another post', () => {
    expect(pickRule([one], { mediaId: '222', text: 'MAU' })).toBeNull()
    expect(pickRule([all, one], { mediaId: '222', text: 'MAU' })?.id).toBe('all')
  })

  it('takes the older rule when two equal ones match', () => {
    const older = rule({ id: 'older', createdAt: new Date('2026-10-01T00:00:00Z') })
    expect(pickRule([all, older], { mediaId: '111', text: 'MAU' })?.id).toBe('older')
  })
})

describe('keywordRule', () => {
  const now = new Date('2026-12-19T10:00:00Z')
  const run = (step: RunStep, hoursAgo = 1): PersonRun => {
    const date = new Date(now.getTime() - hoursAgo * 60 * 60 * 1000)
    return { step, buttons: [], createdAt: date, updatedAt: date }
  }
  const closed = rule({ id: 'closed', keywords: ['MAU'] })
  const open = rule({ id: 'open', keywords: ['MAU'], dmTrigger: true, scope: 'one', mediaId: '111' })
  const picked = (rules: AutoDmRule[], runs: Record<string, PersonRun>, text = 'MAU') =>
    keywordRule(rules, new Map(Object.entries(runs)), text, now)?.id

  it('answers a new person only with rules that opted in', () => {
    expect(picked([closed], {})).toBeUndefined()
    expect(picked([closed, open], {})).toBe('open')
  })

  it('goes on with an unfinished flow of a rule that did not opt in, until it is finished or a day old', () => {
    for (const step of ['started', 'opener_sent', 'follow_requested', 'failed'] as const) {
      expect(picked([closed], { closed: run(step) })).toBe('closed')
      expect(picked([closed], { closed: run(step) }, 'halo')).toBeUndefined()
      expect(picked([closed], { closed: run(step, 25) })).toBeUndefined()
    }
    expect(picked([closed], { closed: run('main_sent') })).toBeUndefined()
  })

  it('puts the unfinished flow before another rule with the same keyword', () => {
    expect(picked([open, closed], { closed: run('follow_requested') })).toBe('closed')
    expect(picked([open, closed], { closed: run('main_sent') })).toBe('open')
  })
})

describe('ruleProblem and parseRuleInput', () => {
  it('accepts a complete rule', () => {
    expect(ruleProblem(input())).toBeNull()
  })

  it('asks for what an enabled section needs', () => {
    expect(ruleProblem(input({ name: ' ' }))).toBe('Isi nama otomatisasi.')
    expect(ruleProblem(input({ scope: 'one', mediaId: null }))).toBe('Pilih post-nya dulu.')
    expect(ruleProblem(input({ keywords: [] }))).toBe('Tambah minimal satu kata kunci.')
    expect(ruleProblem(input({ keywords: [], matchAny: true }))).toBeNull()
    expect(ruleProblem(input({ publicReply: true, publicReplies: [' '] }))).toBe('Isi minimal satu balasan komentar.')
    expect(ruleProblem(input({ openerButton: '' }))).toBe('Isi teks tombol pesan pembuka.')
    expect(ruleProblem(input({ opener: false, openerButton: '' }))).toBeNull()
    expect(ruleProblem(input({ followGate: true }))).toBe('Isi pesan ajakan follow.')
    expect(ruleProblem(input({ mainText: '' }))).toBe('Isi pesan utamanya.')
    expect(ruleProblem(input({ linkButton: true, linkText: 'Buka', linkUrl: 'http://contoh.id' }))).toBe(
      'Link tujuan harus berupa alamat https://.',
    )
  })

  it('keeps button text to 20 characters and template text to 640', () => {
    expect(ruleProblem(input({ openerButton: 'x'.repeat(21) }))).toBe('Teks tombol maksimal 20 karakter.')
    expect(ruleProblem(input({ mainText: 'x'.repeat(641), linkButton: true, linkText: 'Buka', linkUrl: 'https://a.id' }))).toBe(
      'Pesan dengan tombol maksimal 640 karakter.',
    )
    expect(ruleProblem(input({ mainText: 'x'.repeat(641) }))).toBeNull()
  })

  it('trims and dedupes what the browser sent, then validates it', () => {
    const parsed = parseRuleInput({
      ...input(),
      name: '  Link ebook ',
      keywords: [' MAU ', 'mau', 'LINK', ''],
      publicReplies: ['Cek DM ya!', '  '],
      mediaId: '123',
    })
    expect(parsed).toEqual({
      rule: expect.objectContaining({
        name: 'Link ebook',
        keywords: ['MAU', 'LINK'],
        publicReplies: ['Cek DM ya!'],
        mediaId: null,
      }),
    })
  })

  it('reads a rule from a form that does not know the "belum follow" text yet', () => {
    const old: Partial<AutoDmRuleInput> = input()
    delete old.notFollowText
    expect(parseRuleInput(old)).toEqual({ rule: expect.objectContaining({ notFollowText: '' }) })
  })

  it('refuses a payload of the wrong shape', () => {
    expect(parseRuleInput({ ...input(), keywords: 'MAU' })).toEqual({ error: 'Data aturan tidak terbaca.' })
    expect(parseRuleInput(null)).toEqual({ error: 'Data aturan tidak terbaca.' })
    expect(parseRuleInput({ ...input(), scope: 'one', mediaId: '12a' })).toEqual({ error: 'Pilih post-nya dulu.' })
  })
})

describe('the DMs a rule sends', () => {
  const next = (target: AutoDmRule, kind: AnswerKind, step: RunStep, follows: boolean | null = null) =>
    nextDm(target, 'kopisenja', { kind, step, follows })
  const gated = rule({ followGate: true, followText: 'Follow dulu yuk', followButton: 'Sudah follow ✅' })

  it('opens with the button message, then asks to follow or sends the main message', () => {
    expect(next(gated, 'keyword', 'started')).toEqual({
      step: 'opener_sent',
      message: {
        text: 'Mau linknya? Tekan tombol di bawah 👇',
        buttons: [{ type: 'postback', title: 'Kirim linknya', payload: `autodm:${RULE_ID}` }],
      },
    })
    expect(next(gated, 'tap', 'opener_sent', false).message).toEqual({
      text: 'Follow dulu yuk',
      buttons: [
        { type: 'web_url', title: 'Buka profil', url: 'https://www.instagram.com/kopisenja/' },
        { type: 'postback', title: 'Sudah follow ✅', payload: `autodm:${RULE_ID}` },
      ],
    })
    expect(next(gated, 'tap', 'opener_sent', true).step).toBe('main_sent')
  })

  it('checks the follow for every DM but the opener and a main message they already got', () => {
    expect(needsFollowCheck(gated, 'keyword', 'started')).toBe(false)
    expect(needsFollowCheck(gated, 'tap', 'opener_sent')).toBe(true)
    expect(needsFollowCheck(gated, 'keyword', 'follow_requested')).toBe(true)
    expect(needsFollowCheck(gated, 'tap', 'main_sent')).toBe(false)
    expect(needsFollowCheck(rule(), 'tap', 'opener_sent')).toBe(false)
  })

  it('always has a DM with text within Instagram’s limit, whatever the state', () => {
    const long = { ...gated, notFollowText: '{akun}'.repeat(106) }
    for (const opener of [true, false]) {
      for (const kind of ['keyword', 'tap'] as const) {
        for (const step of ['started', 'opener_sent', 'follow_requested', 'main_sent', 'failed'] as const) {
          for (const follows of [true, false, null]) {
            const { text } = next({ ...long, opener }, kind, step, follows).message
            expect(text.length).toBeGreaterThan(0)
            expect(text.length).toBeLessThanOrEqual(640)
          }
        }
      }
    }
  })

  it('adds the link button to the main message', () => {
    const linked = rule({ linkButton: true, linkText: 'Download', linkUrl: 'https://contoh.id/ebook' })
    expect(next(linked, 'tap', 'opener_sent').message.buttons).toEqual([
      { type: 'web_url', title: 'Download', url: 'https://contoh.id/ebook' },
    ])
  })
})

describe('tappedRule', () => {
  const now = new Date('2026-12-19T16:00:00Z')
  const other = rule({ id: '00000000-0000-4000-8000-000000000002', openerButton: 'Kirim linknya' })
  const run = (step: RunStep, minutesAgo: number): PersonRun => {
    const date = new Date(now.getTime() - minutesAgo * 60_000)
    return { step, buttons: [], createdAt: date, updatedAt: date }
  }

  it('prefers the rule that still waits when two rules share a button title', () => {
    const runs = new Map([[RULE_ID, run('opener_sent', 30)], [other.id, run('main_sent', 1)]])
    expect(tappedRule([rule(), other], runs, 'Kirim linknya', now)?.rule.id).toBe(RULE_ID)
  })

  it('ignores the title from someone the rule never wrote to, and "sudah" a day later', () => {
    expect(tappedRule([rule()], new Map(), 'Kirim linknya', now)).toBeNull()
    const gated = rule({ followGate: true, followButton: 'Sudah follow' })
    expect(tappedRule([gated], new Map([[RULE_ID, run('follow_requested', 60)]]), 'sudah', now)?.typed).toBe(true)
    expect(tappedRule([gated], new Map([[RULE_ID, run('follow_requested', 25 * 60)]]), 'sudah', now)).toBeNull()
  })
})

describe('toRuleInput', () => {
  it('keeps only the form’s fields and gives an empty variation to type into', () => {
    const copy = toRuleInput(rule({ publicReplies: [] }))
    expect(copy).toEqual({ ...input(), publicReplies: [''] })
    expect(copy).not.toHaveProperty('id')
  })
})

describe('postback payloads', () => {
  it('round-trips the rule id and refuses anything else', () => {
    expect(ruleIdFromPayload(postbackPayload(RULE_ID))).toBe(RULE_ID)
    expect(ruleIdFromPayload('autodm:not-a-uuid')).toBeNull()
    expect(ruleIdFromPayload('GET_STARTED')).toBeNull()
  })
})

describe('pickVariation', () => {
  it('picks one variation by the random number', () => {
    expect(pickVariation(['a', 'b', 'c'], () => 0)).toBe('a')
    expect(pickVariation(['a', 'b', 'c'], () => 0.99)).toBe('c')
  })
})

describe('a TikTok rule', () => {
  it('is a trigger and one message, whatever was filled in for Instagram', () => {
    const rule = input({
      platform: 'tiktok',
      scope: 'one',
      mediaId: '1790',
      publicReply: true,
      publicReplies: ['Cek DM ya'],
      followGate: true,
      linkButton: true,
      mainText: ' Harganya Rp25.000 ya kak ',
    })
    expect(normalizeRule(rule)).toMatchObject({
      platform: 'tiktok',
      scope: 'all',
      mediaId: null,
      publicReply: false,
      opener: false,
      followGate: false,
      linkButton: false,
      mainText: 'Harganya Rp25.000 ya kak',
    })
    expect(parseRuleInput(rule)).toHaveProperty('rule.platform', 'tiktok')
  })

  it('refuses a platform it does not know', () => {
    expect(parseRuleInput({ ...input(), platform: 'whatsapp' })).toHaveProperty('error')
  })
})
