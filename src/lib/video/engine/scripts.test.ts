import { describe, expect, it } from 'vitest'
import type { CaptionWord } from '../doc'
import { docFonts, unsupportedCharacters } from './fonts'
import { EMOJI_FAMILY, pictureRuns, scriptNeeds, visualOrder, withFallbacks } from './scripts'
import { doc, text, textStyle } from './test-doc'

const words = (line: string): CaptionWord[] => line.split(' ').map((word, i) => ({ text: word, startMs: i * 400, endMs: i * 400 + 350 }))

describe('writing systems', () => {
  it('asks for nothing more for Indonesian and English', () => {
    expect(scriptNeeds('Kopi susu “Senja” cuma €2 – buka 07.00…')).toEqual({ families: [], missing: [] })
  })

  it.each([
    ['コーヒー 東京', 'Noto Sans JP'],
    ['咖啡很好喝', 'Noto Sans SC'],
    ['커피 맛있어', 'Noto Sans KR'],
    ['قهوة', 'Noto Sans Arabic'],
  ])('draws %s with %s', (line, family) => {
    expect(scriptNeeds(line)).toEqual({ families: [family], missing: [] })
  })

  it('takes emoji from the emoji font first, whole flags and families included', () => {
    expect(scriptNeeds('Halo ☕ 🇮🇩 👨‍👩‍👧 👍🏽 1️⃣')).toEqual({ families: [EMOJI_FAMILY], missing: [] })
    expect(scriptNeeds('東京 ☕').families[0]).toBe(EMOJI_FAMILY)
  })

  it('names what none of the fonts has, once', () => {
    expect(scriptNeeds('กาแฟ กา').missing).toEqual(['ก', 'า', 'แ', 'ฟ'])
    const project = doc({ texts: [text('t', { text: 'กา' })], captions: { ...doc().captions, on: true, words: words('kopi กา') } })
    expect(unsupportedCharacters(project)).toEqual(['ก', 'า'])
  })

  it('loads a fallback only for the project that uses it', () => {
    const plain = doc({ texts: [text('t')] })
    expect(docFonts(plain).map((font) => font.name)).toEqual(['Poppins'])
    const mixed = doc({ texts: [text('t', { text: 'Kopi ☕', style: textStyle })] })
    expect(docFonts(mixed).map((font) => font.name)).toEqual(['Poppins', EMOJI_FAMILY])
  })

  it('cuts out the signs that have to be drawn as pictures', () => {
    expect(pictureRuns('Kopi')).toBeNull()
    expect(pictureRuns('I ❤️ kopi')).toEqual([{ text: 'I ', picture: false }, { text: '❤️', picture: true }, { text: ' kopi', picture: false }])
  })

  it('keeps the reading order of each language in a mixed line', () => {
    const line = (value: string) => value.split(' ').map((word) => ({ text: word }))
    const shown = (value: string, rightToLeft: boolean) => visualOrder(line(value), rightToLeft).map((word) => word.text).join(' ')
    expect(shown('kata قهوة لذيذة sekali', false)).toBe('kata لذيذة قهوة sekali')
    expect(shown('قهوة Kopi Senja لذيذة', true)).toBe('لذيذة Kopi Senja قهوة')
  })

  it('puts the fallbacks before the generic family', () => {
    expect(withFallbacks("'Poppins', sans-serif", ['Noto Sans JP'])).toBe("'Poppins', 'Noto Sans JP', sans-serif")
  })
})
