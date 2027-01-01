import { lookup as lookupName } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchImage, fetchPicture, fetchPublic, isPublicAddress, isPublicHost, RemoteFetchError, unwrapGoogleLink } from './web-fetch'

vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }))
vi.mock('node:dns', async (original) => ({ ...await original<object>(), lookup: vi.fn() }))

const fetchMock = vi.fn<typeof fetch>()
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(lookup).mockResolvedValue([{ address: '93.184.215.14', family: 4 }] as never)
})

afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('isPublicAddress', () => {
  it.each(['127.0.0.1', '10.1.2.3', '169.254.1.1', '100.64.0.1', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', 'ff02::1', '::ffff:192.168.1.1',
    '192.0.2.1', '198.18.0.1', '198.51.100.7', '203.0.113.9', '240.0.0.1', '64:ff9b::7f00:1', '2001::1', '2001:db8::1', '2002:7f00:1::', 'fec0::1'])(
    'rejects %s',
    (address) => expect(isPublicAddress(address)).toBe(false),
  )

  it.each(['8.8.8.8', '172.32.0.1', '198.20.0.1', '2001:4860::8888', '2606:4700::1111'])('accepts %s', (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })
})

describe('isPublicHost', () => {
  it.each(['localhost', 'app.localhost', 'nas.local', '127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'intranet'])(
    'rejects %s',
    (host) => {
      expect(isPublicHost(host)).toBe(false)
    },
  )

  it.each(['kopisinar.id', 'scontent.cdninstagram.com', '8.8.8.8', '172.32.0.1', '2001:4860::8888'])('accepts %s', (host) => {
    expect(isPublicHost(host)).toBe(true)
  })
})

describe('fetchPublic', () => {
  it('returns the body, its type and where the redirects ended', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: '/home' } }))
      .mockResolvedValueOnce(new Response('<html></html>', { headers: { 'content-type': 'text/html' } }))

    const page = await fetchPublic('https://kopisinar.id', 1024)

    expect(new TextDecoder().decode(page.bytes)).toBe('<html></html>')
    expect(page).toMatchObject({ contentType: 'text/html', url: 'https://kopisinar.id/home' })
    expect(String(fetchMock.mock.calls[1][0])).toBe('https://kopisinar.id/home')
  })

  it('refuses a name that answers differently once the connection is made', async () => {
    vi.unstubAllGlobals()
    let asked = 0
    const server = createServer((_request, response) => { asked++; response.end('rahasia') }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const answer = (address: string) => vi.mocked(lookupName).mockImplementation(((_name: string, _options: object, done: (error: null, addresses: object[]) => void) => done(null, [{ address, family: 4 }])) as never)
    try {
      answer('127.0.0.1')
      await expect(fetchPublic(`http://kopisinar.id:${(server.address() as AddressInfo).port}/`, 1024)).rejects.toThrow('Tidak bisa dihubungi.')
      expect(lookupName).toHaveBeenCalled()
      expect(asked).toBe(0)
    } finally { server.close() }
  })

  it('refuses a public name that resolves into the local network', async () => {
    vi.mocked(lookup).mockResolvedValue([{ address: '127.0.0.1', family: 4 }] as never)

    await expect(fetchPublic('https://kopisinar.id', 1024)).rejects.toThrow('Alamat jaringan lokal atau privat tidak diambil.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses a redirect outside an allowed website host', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://cdn.other.com/page' } }))

    await expect(fetchPublic('https://kopisinar.id', 1024, { allowedHostname: 'kopisinar.id' })).rejects.toThrow(
      'Redirect keluar dari domain website tidak diikuti.',
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('refuses a redirect into the local network before following it', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:54321/' } }))

    await expect(fetchPublic('https://kopisinar.id', 1024)).rejects.toThrow('Alamat jaringan lokal atau privat tidak diambil.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(['file:///etc/passwd', 'http://user:pass@kopisinar.id', 'http://192.168.0.1/'])('refuses %s without fetching', async (url) => {
    await expect(fetchPublic(url, 1024)).rejects.toBeInstanceOf(RemoteFetchError)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stops reading past the size limit', async () => {
    fetchMock.mockResolvedValueOnce(new Response('x'.repeat(2048)))

    await expect(fetchPublic('https://kopisinar.id', 1024)).rejects.toThrow('Ukurannya melebihi batas.')
  })

  it('reports HTTP errors and timeouts without the URL', async () => {
    fetchMock.mockResolvedValueOnce(new Response('nope', { status: 404 }))
    await expect(fetchPublic('https://kopisinar.id/?token=secret', 1024)).rejects.toThrow('Server menjawab HTTP 404.')

    fetchMock.mockRejectedValueOnce(Object.assign(new Error('https://kopisinar.id/?token=secret'), { name: 'TimeoutError' }))
    const error = await fetchPublic('https://kopisinar.id/?token=secret', 1024).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ message: 'Terlalu lama menjawab.' })
  })

  it('gives up after four redirects', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: '/again' } }))

    await expect(fetchPublic('https://kopisinar.id', 1024)).rejects.toThrow('Terlalu banyak redirect.')
    expect(fetchMock).toHaveBeenCalledTimes(5)
  })
})

describe('fetchImage', () => {
  it('judges the type by the bytes', async () => {
    fetchMock.mockResolvedValueOnce(new Response(PNG, { headers: { 'content-type': 'image/jpeg' } }))

    await expect(fetchImage('https://kopisinar.id/logo.jpg')).resolves.toMatchObject({ type: 'image/png' })
  })

  it('introduces itself as asked', async () => {
    fetchMock.mockImplementation(async () => new Response(PNG))

    await fetchImage('https://kopisinar.id/a.png', 1024, { userAgent: 'CarouselyBot/1.0 (+https://carousely.ai.id)' })
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('user-agent')).toBe('CarouselyBot/1.0 (+https://carousely.ai.id)')
  })

  it('rejects files that are not JPEG, PNG or WebP', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<svg></svg>', { headers: { 'content-type': 'image/png' } }))

    await expect(fetchImage('https://kopisinar.id/logo.png')).rejects.toThrow('bukan gambar JPEG, PNG, atau WebP')
  })
})

it('takes the picture out of a Google result link and leaves other addresses alone', () => {
  const picture = 'https://kopisinar.id/wp-content/a b.jpeg?x=1&y=2'
  expect(unwrapGoogleLink(` https://www.google.co.id/imgres?q=kopi&imgurl=${encodeURIComponent(picture)}&imgrefurl=https%3A%2F%2Fkopisinar.id `)).toBe(picture)
  expect(unwrapGoogleLink('https://www.google.com/url?sa=i&url=https%3A%2F%2Fkopisinar.id%2F')).toBe('https://kopisinar.id/')
  for (const other of ['https://google.com.jahat.id/imgres?imgurl=https://a.id/b.jpg', 'https://www.google.com/imgres?imgurl=file:///etc/passwd', 'https://kopisinar.id/imgres?imgurl=https://a.id', 'foto']) {
    expect(unwrapGoogleLink(other)).toBe(other)
  }
})

describe('fetchPicture', () => {
  const bytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))

  it('lets AVIF and GIF through beside JPEG, PNG and WebP, by their bytes', async () => {
    fetchMock.mockResolvedValueOnce(new Response(bytes('\0\0\0\x1cftypavif\0\0\0\0'), { headers: { 'content-type': 'image/jpeg' } }))
    await expect(fetchPicture('https://kopisinar.id/a.jpg')).resolves.toMatchObject({ jpeg: false })
    fetchMock.mockResolvedValueOnce(new Response(bytes('GIF89a\x01\0\x01\0')))
    await expect(fetchPicture('https://kopisinar.id/a.gif')).resolves.toMatchObject({ jpeg: false })
    fetchMock.mockResolvedValueOnce(new Response(PNG))
    await expect(fetchPicture('https://kopisinar.id/a.png')).resolves.toMatchObject({ jpeg: false })
  })

  it('refuses SVG and other documents whatever the header says', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'content-type': 'image/png' } }))
    await expect(fetchPicture('https://kopisinar.id/a.png')).rejects.toThrow('bukan gambar')
    fetchMock.mockResolvedValueOnce(new Response(bytes('\0\0\0\x1cftypmp42\0\0\0\0')))
    await expect(fetchPicture('https://kopisinar.id/a.mp4')).rejects.toThrow('bukan gambar')
  })
})
