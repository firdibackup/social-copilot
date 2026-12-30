import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchPublic } from '../web-fetch'
import { backgroundOn } from './wikipedia'

vi.mock('../web-fetch', () => ({ fetchPublic: vi.fn() }))

const text = 'Bono adalah gelombang pasang yang naik ke Sungai Kampar. '.repeat(8)
/** One search, then the article it leads to. */
const found = (titles: string[], page: object = { title: titles[0], extract: `${text}\n\n== Lihat pula ==\nSilver Dragon` }) => {
  const answers = [{ query: { search: titles.map((title) => ({ title })) } }, { query: { pages: [page] } }]
  vi.mocked(fetchPublic).mockReset().mockImplementation(async (url) => ({ bytes: new TextEncoder().encode(JSON.stringify(answers.shift())), contentType: 'application/json', url }))
}

describe('backgroundOn', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

  it('reads the article whose name is said, without its lists of links', async () => {
    found(['Sungai Musi', 'Bono (ombak)'])
    expect(await backgroundOn('Bono Sungai Kampar', 'Ombak di sungai')).toEqual({ title: 'Bono (ombak)', text: text.trim() })
    expect(vi.mocked(fetchPublic).mock.calls[1][0]).toContain('titles=Bono')
    expect(vi.mocked(fetchPublic).mock.calls.map(([, , options]) => options?.userAgent)).toEqual(Array(2).fill(expect.stringContaining('Carousely')))
  })

  it('takes no article about something else, no stub and no list of meanings', async () => {
    found(['Bonobo'])
    expect(await backgroundOn('Bono', '')).toBeNull()
    found(['Bono'], { extract: 'Bono adalah desa.' })
    expect(await backgroundOn('Bono', '')).toBeNull()
    found(['Bono'], { extract: text, pageprops: { disambiguation: '' } })
    expect(await backgroundOn('Bono', '')).toBeNull()
  })

  it('goes on without when Wikipedia is silent', async () => {
    vi.mocked(fetchPublic).mockReset().mockRejectedValue(new Error('putus'))
    expect(await backgroundOn('Bono', '')).toBeNull()
    expect(await backgroundOn('', 'Bono')).toBeNull()
    expect(fetchPublic).toHaveBeenCalledTimes(1)
  })
})
