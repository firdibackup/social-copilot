import 'server-only'
import { lookup as lookupName, type LookupAddress } from 'node:dns'
import { lookup } from 'node:dns/promises'
import { createWriteStream } from 'node:fs'
import { isIP, type LookupFunction } from 'node:net'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadable } from 'node:stream/web'
import { imageType, MAX_IMAGE_BYTES, type ImageType } from './image'

const TIMEOUT_MS = 10_000
const DOWNLOAD_MS = 5 * 60_000
const MAX_REDIRECTS = 4
const USER_AGENT = 'Mozilla/5.0 (compatible; Carousely/1.0)'

/** A page or file outside the app could not be fetched. The message is safe to show to the owner. */
export class RemoteFetchError extends Error {
  override name = 'RemoteFetchError'
}

const PRIVATE_IPV4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^192\.0\.[02]\./,
  /^198\.(1[89]|51\.100)\./,
  /^203\.0\.113\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^(22[4-9]|2[3-5]\d)\./,
]

const normalizedAddress = (address: string) => address.toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '')

/** Only 2000::/3 is public, without the parts that are reserved or carry an IPv4 address inside (Teredo, 6to4). */
function isPublicIpv6(value: string): boolean {
  const [first, second] = value.split(':').map((part) => Number.parseInt(part || '0', 16))
  if (first < 0x2000 || first >= 0x3fff || first === 0x2002) return false
  return first !== 0x2001 || (second >= 0x200 && second !== 0xdb8)
}

export function isPublicAddress(address: string): boolean {
  const value = normalizedAddress(address)
  const family = isIP(value)
  if (family === 4) return !PRIVATE_IPV4.some((range) => range.test(value))
  if (family === 6) return isPublicIpv6(value)
  return false
}

/** False for hosts that are explicitly local, private or not fully qualified. */
export function isPublicHost(hostname: string): boolean {
  const host = normalizedAddress(hostname)
  if (host === 'localhost' || /\.(localhost|local|internal)$/.test(host)) return false
  if (isIP(host)) return isPublicAddress(host)
  return host.includes('.')
}

async function assertPublicDns(hostname: string): Promise<void> {
  if (isIP(normalizedAddress(hostname))) return
  let addresses: { address: string }[]
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true })
  } catch {
    throw new RemoteFetchError('Alamat website tidak ditemukan.')
  }
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new RemoteFetchError('Alamat jaringan lokal atau privat tidak diambil.')
  }
}

const lookupPublic: LookupFunction = (hostname, options, callback) => {
  lookupName(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, '')
    if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) return callback(new Error('private address'), '')
    if (options.all) return callback(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

let guard: object | undefined
/**
 * fetch resolves the name again when it connects, so a name could answer with a public address for the check and with
 * a private one for the connection. This agent checks the address it really connects to. Node doesn't export its own
 * undici; the constructor of its global agent is the same class.
 */
function guardedAgent(): object | undefined {
  if (guard) return guard
  // Reading a fetch class makes Node load undici, which sets the symbol.
  void Headers
  const agent = (globalThis as Record<symbol, unknown>)[Symbol.for('undici.globalDispatcher.1')]
  if (!agent) return undefined
  const Agent = agent.constructor as new (options: object) => object
  return guard = new Agent({ connect: { lookup: lookupPublic } })
}

function checkedUrl(input: string | URL, base?: URL): URL {
  let url: URL
  try {
    url = new URL(input, base)
  } catch {
    throw new RemoteFetchError('Alamatnya tidak valid.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new RemoteFetchError('Hanya alamat http atau https.')
  if (url.username || url.password || !isPublicHost(url.hostname)) {
    throw new RemoteFetchError('Alamat jaringan lokal atau privat tidak diambil.')
  }
  return url
}

async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'))
  if (declared > maxBytes) throw new RemoteFetchError('Ukurannya melebihi batas.')
  if (!response.body) return new Uint8Array()

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > maxBytes) {
      await reader.cancel()
      throw new RemoteFetchError('Ukurannya melebihi batas.')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

export interface FetchPublicOptions {
  allowedHostname?: string
  userAgent?: string
}

export interface Fetched {
  bytes: Uint8Array
  contentType: string
  /** Where the last redirect ended. */
  url: string
}

/** GETs a public URL, checking every redirect hop itself. Errors carry no URL: Instagram CDN links are signed. */
async function openPublic(input: string, options: FetchPublicOptions, signal: () => AbortSignal): Promise<{ response: Response; url: string }> {
  let url = checkedUrl(input)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (options.allowedHostname && url.hostname !== options.allowedHostname) {
      throw new RemoteFetchError('Redirect keluar dari domain website tidak diikuti.')
    }
    await assertPublicDns(url.hostname)
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { 'user-agent': options.userAgent ?? USER_AGENT, accept: '*/*' },
      signal: signal(),
      dispatcher: guardedAgent(),
    } as RequestInit).catch((error: unknown) => {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      throw new RemoteFetchError(timedOut ? 'Terlalu lama menjawab.' : 'Tidak bisa dihubungi.')
    })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel()
      url = checkedUrl(location, url)
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new RemoteFetchError(`Server menjawab HTTP ${response.status}.`)
    }
    return { response, url: url.toString() }
  }
  throw new RemoteFetchError('Terlalu banyak redirect.')
}

export async function fetchPublic(input: string, maxBytes: number, options: FetchPublicOptions = {}): Promise<Fetched> {
  const { response, url } = await openPublic(input, options, () => AbortSignal.timeout(TIMEOUT_MS))
  const bytes = await readLimited(response, maxBytes)
  return { bytes, contentType: response.headers.get('content-type') ?? '', url }
}

/** Like fetchPublic, for files too big for memory: written to `path` as they arrive. */
export async function downloadPublic(input: string, path: string, maxBytes: number, signal: AbortSignal, options: FetchPublicOptions = {}): Promise<{ contentType: string; bytes: number }> {
  const whole = AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)])
  const { response } = await openPublic(input, options, () => whole)
  if (Number(response.headers.get('content-length')) > maxBytes || !response.body) {
    await response.body?.cancel()
    throw new RemoteFetchError('Ukurannya melebihi batas.')
  }
  let bytes = 0
  const limit = new Transform({
    transform(chunk: Buffer, _encoding, next) {
      bytes += chunk.length
      next(bytes > maxBytes ? new RemoteFetchError('Ukurannya melebihi batas.') : null, chunk)
    },
  })
  await pipeline(Readable.fromWeb(response.body as WebReadable), limit, createWriteStream(path), { signal: whole }).catch((error: unknown) => {
    signal.throwIfAborted()
    throw error instanceof RemoteFetchError ? error : new RemoteFetchError('Terputus saat diunduh.')
  })
  return { contentType: response.headers.get('content-type') ?? '', bytes }
}

/** Google's own link of a search result carries the address of the picture or page it points to; any other address stays as it is. */
export function unwrapGoogleLink(input: string): string {
  const value = input.trim()
  if (!URL.canParse(value)) return value
  const { hostname, pathname, searchParams } = new URL(value)
  if (!/^(www\.|images\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(hostname)) return value
  const target = pathname === '/imgres' ? searchParams.get('imgurl') : pathname === '/url' ? searchParams.get('url') ?? searchParams.get('q') : null
  return target && /^https?:\/\//i.test(target) ? target : value
}

/** A JPEG, PNG or WebP, judged by its bytes. */
export async function fetchImage(input: string, maxBytes = MAX_IMAGE_BYTES, options: FetchPublicOptions = {}): Promise<{ bytes: Uint8Array; type: ImageType }> {
  const { bytes } = await fetchPublic(input, maxBytes, options)
  const type = imageType(bytes)
  if (!type) throw new RemoteFetchError('File itu bukan gambar JPEG, PNG, atau WebP.')
  return { bytes, type }
}

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
/** ISO-BMFF brands of AVIF stills and sequences. */
const AVIF_BRANDS = new Set(['avif', 'avis'])

/**
 * A picture copied from the web for the layer editor: JPEG, PNG, WebP, and also AVIF or GIF, which many sites and
 * CDNs serve instead; judged by its bytes, never by the address or the header. SVG is refused: it is a document.
 * The caller re-encodes it with sharp, so only the formats sharp decodes safely are let through.
 */
export async function fetchPicture(input: string, maxBytes = MAX_IMAGE_BYTES): Promise<{ bytes: Uint8Array; jpeg: boolean }> {
  const { bytes } = await fetchPublic(input, maxBytes)
  const type = imageType(bytes)
  const avif = bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp' && AVIF_BRANDS.has(ascii(bytes, 8, 12))
  const gif = bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(bytes, 0, 6))
  if (!type && !avif && !gif) throw new RemoteFetchError('File itu bukan gambar JPEG, PNG, WebP, AVIF, atau GIF.')
  return { bytes, jpeg: type === 'image/jpeg' }
}
