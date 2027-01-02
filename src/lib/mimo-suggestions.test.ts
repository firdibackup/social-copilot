import { describe, expect, it } from 'vitest'
import en from '../../messages/en/editor.json'
import id from '../../messages/id/editor.json'
import { CHAT_MESSAGE_MAX } from './buat-chat-options'
import { captionAsks, offeredOptions, SCRIPT_TOPICS, SHOWN, targetAsks, topicAsks } from './mimo-suggestions'

const slide = (title: string, visual = 'Cangkir kopi') => ({ label: '', title, body: '', visual })
const SLIDES = [slide('Kopi kamu pahit?'), slide('Giling lebih kasar'), slide('Simpan dulu')]

describe('what Mimo suggests', () => {
  it('asks for a number in the hook only when the slides after it hold one', () => {
    expect(topicAsks('opening', SLIDES)).toEqual(['threeHooks', 'warning', 'curious', 'myth'])
    expect(topicAsks('opening', [slide('3 sebab kopi pahit'), SLIDES[1]])).not.toContain('hookNumber')
    expect(topicAsks('opening', [SLIDES[0], slide('Seduh 4 menit'), SLIDES[2]])).toEqual(['threeHooks', 'warning', 'curious', 'hookNumber'])
  })

  it('offers to fill in pictures only while one is empty', () => {
    expect(topicAsks('picture', SLIDES)).toEqual(['varied', 'realScene', 'closeUp', 'peopleAtWork'])
    expect(topicAsks('picture', [SLIDES[0], slide('Isi', ' ')])[0]).toBe('fillPictures')
  })

  it('follows the slide that was touched: opening, content, closing, or its picture', () => {
    const asks = (at: number, part: 'slide' | 'picture' = 'slide') => targetAsks({ slide: at, part }, SLIDES)
    expect(asks(0)).toEqual(topicAsks('opening', SLIDES))
    expect(asks(1)).toContain('slideExample')
    expect(asks(2)).toEqual(topicAsks('closing', SLIDES))
    expect(asks(2, 'picture')).toContain('pictureAngle')
    expect(targetAsks({ slide: 0, part: 'slide' }, [SLIDES[0]])).toContain('warning')
  })

  it('writes a picture that is still empty instead of changing it', () => {
    const asks = targetAsks({ slide: 1, part: 'picture' }, [SLIDES[0], slide('Isi', ' ')])
    expect(asks).toContain('pictureFill')
    expect(asks).not.toContain('pictureBright')
  })

  it('has a short name and a whole request in both languages for each, four at a time', () => {
    const lists = [...SCRIPT_TOPICS.flatMap((topic) => [topicAsks(topic, SLIDES), topicAsks(topic, [slide('1', ''), slide('2', '')])]),
      targetAsks({ slide: 1, part: 'slide' }, SLIDES), targetAsks({ slide: 1, part: 'picture' }, SLIDES), targetAsks({ slide: 0, part: 'picture' }, [slide('1', '')]), captionAsks('post'), captionAsks('reel')]
    for (const list of lists) expect(list).toHaveLength(SHOWN)
    const used = new Set<string>(lists.flat())
    for (const { mimoChat } of [id, en]) {
      expect(new Set(Object.keys(mimoChat.ask))).toEqual(used)
      for (const { name, request } of Object.values(mimoChat.ask)) {
        expect(name.length, name).toBeLessThanOrEqual(20)
        expect(request.length).toBeGreaterThan(name.length)
        expect(request.length).toBeLessThan(CHAT_MESSAGE_MAX / 4)
      }
    }
  })
})

describe('options to choose from', () => {
  const said = (text: string, more = {}) => [{ from: 'owner' as const, text: 'Kasih 3' }, { from: 'mimo' as const, text, ...more }]
  it('finds the numbered ones in the last answer', () => {
    expect(offeredOptions(said('Ini pilihannya:\n1. Kopi pahit?\n2. Jangan buang\n3) Salah giling'))).toEqual([1, 2, 3])
  })
  it('finds none in other words, or once the script was changed', () => {
    expect(offeredOptions([])).toEqual([])
    expect(offeredOptions(said('Slide 1 sudah kuganti.'))).toEqual([])
    expect(offeredOptions(said('2. Jangan buang\n3. Salah giling'))).toEqual([])
    expect(offeredOptions(said('1. A\n2. B', { slides: { before: SLIDES, after: SLIDES } }))).toEqual([])
    expect(offeredOptions([...said('1. A\n2. B'), { from: 'owner', text: 'pakai 2' }])).toEqual([])
  })
})
