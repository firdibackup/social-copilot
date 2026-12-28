import { describe, expect, it } from 'vitest'
import { buildVisualMessages, commonsCoverPrompt, commonsCredit, parsePick, parseVisualPlan, type CommonsCover } from './boost-visual'

const story = {
  title: 'WhatsApp mulai pulih', summary: 'Layanan sempat terganggu.', url: 'https://contoh.id/wa', source: 'Contoh',
  date: '15 Desember 2026', article: 'Pengguna tidak bisa mengirim pesan.',
}
const slides = [{ label: 'Hook', title: 'WhatsApp mati?', body: '' }, { label: 'Fakta', title: 'Pesan tertahan', body: 'Sejak siang.' }]

const cover = (author: string, license = 'CC BY 4.0'): CommonsCover['photos'][number] => ({
  bytes: Buffer.from(''),
  photo: { title: 'Foto', about: '', author, license, pageUrl: `https://commons.wikimedia.org/wiki/${author}`, thumbUrl: '', imageUrl: '', width: 1000, height: 1000 },
})

describe('buildVisualMessages', () => {
  it('works from the story and the script, and forbids props from elsewhere', () => {
    const [system, user] = buildVisualMessages(story, slides, null)
    expect(system.content).toContain('cangkir kopi')
    // An invented café front under the café's own name passes for a photo of it (QA, 28 Dec 2026).
    expect(system.content).toContain('yang DISEBUT NAMANYA di berita tidak boleh digambar')
    expect(user.content).toContain('Pengguna tidak bisa mengirim pesan.')
    expect(user.content).toContain('2. [Fakta] Pesan tertahan')
    expect(user.content).toContain('foto_layak: null')
  })

  it('shows the news photo when there is one to judge', () => {
    const [, user] = buildVisualMessages(story, slides, 'data:image/jpeg;base64,AA')
    expect(user.content).toContainEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AA' } })
  })
})

describe('parseVisualPlan', () => {
  it('lines scenes up with the slides, with none for the cover', () => {
    expect(parseVisualPlan(JSON.stringify({
      sensitif: false, foto_layak: true, cari: ['WhatsApp', 'WhatsApp', 7, 'Surabaya'], sampul: 'A phone.', gambar: ['A stuck\n chat.', 3], suasana: 'cool light',
    }), 4)).toEqual({
      sensitive: false, newsPhotoFits: true, queries: ['WhatsApp', 'Surabaya'], cover: 'A phone', scenes: ['', 'A stuck chat', '', ''], mood: 'cool light',
    })
  })

  it('refuses an answer that is not JSON', () => {
    expect(() => parseVisualPlan('maaf', 3)).toThrow()
  })
})

describe('parsePick', () => {
  it("turns the sheet's numbers into the chosen photos' own order", () => {
    expect(parsePick('{"pilih":[5,2,2,40],"adegan":"Photo 5 on photo 2, near photo 9."}', 12, 3))
      .toEqual({ picked: [4, 1], scene: 'photo 1 on photo 2, near the photo' })
  })

  it('takes no more than allowed, and nothing when none fits', () => {
    expect(parsePick('{"pilih":[3,1],"adegan":""}', 12, 1).picked).toEqual([2])
    expect(parsePick('{"pilih":[]}', 12, 3).picked).toEqual([])
  })
})

describe('Commons cover', () => {
  it('blends the real objects and keeps old figures out', () => {
    const prompt = commonsCoverPrompt({ photos: [cover('Ani')], scene: 'photo 1 at dusk' }, story, 'WhatsApp mati?', 'cool light')
    expect(prompt).toContain('Scene: photo 1 at dusk.')
    expect(prompt).toContain('no readable digits')
    expect(prompt).toContain('none of its sentences')
    expect(prompt).toContain('No faces')
  })

  it('credits every photo with its licence and page', () => {
    const credit = commonsCredit({ photos: [cover('Ani'), cover('Budi', 'CC0')], scene: '' }, 'id', true)
    expect(credit.label).toBe('Foto: Ani, Budi / Wikimedia · diolah AI')
    expect(credit.caption).toContain('Ani, CC BY 4.0, https://commons.wikimedia.org/wiki/Ani')
    expect(credit.caption).toContain('Budi, CC0, https://commons.wikimedia.org/wiki/Budi')
  })

  it('names Commons alone when the authors are too long for the cover', () => {
    expect(commonsCredit({ photos: [cover('Seorang Fotografer Dengan Nama Panjang')], scene: '' }, 'en', false).label)
      .toBe('Photo: Wikimedia Commons · extended by AI')
  })
})
