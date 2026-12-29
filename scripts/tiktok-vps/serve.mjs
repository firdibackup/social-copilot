/**
 * Looks up TikTok videos for a topic, for the video process on the same machine. `GET /cari?q=konser+bts` answers
 * {status, videos: [{id, user, caption, thumb}]}, `GET /ambil?user=…&id=…` the video file itself. It listens on a Unix
 * socket that systemd opens (carousely-tiktok.socket), so nothing on the network can reach it and the socket's group
 * decides who may ask.
 *
 * It reads only what TikTok shows to a visitor who isn't signed in: no account, cookie, proxy or solved captcha. When
 * TikTok refuses, it stops asking for a while.
 */
import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { openChrome } from './chrome.mjs'
import { withFilm } from './film.mjs'
import { freshUntil, isVideo, pageOf, slugOf, verdict, videosOf } from './rules.mjs'

const TABS = 2
const FILMS = 2
const QUEUE_MAX = 20
const PAGE_MS = 14_000
const POLL_MS = 400
/** Enough results to stop waiting for more. */
const ENOUGH = 12
const IDLE_MS = 2 * 60_000
const CACHE_MAX = 200
const CACHE_MS = 6 * 60 * 60_000
/** "Nothing found" is worth asking again sooner. */
const EMPTY_MS = 10 * 60_000
const REST_MS = 30 * 60_000
const REST_MAX_MS = 6 * 60 * 60_000

const READ = `JSON.stringify({
  found: [...document.querySelectorAll('a[href*="/video/"]')].slice(0, 200).map((a) => { const img = a.querySelector('img') || a.parentElement?.parentElement?.querySelector('img'); return { href: a.href.slice(0, 300), thumb: (img?.src || '').slice(0, 2000), alt: (img?.alt || a.title || '').slice(0, 1000), shown: (a.parentElement?.parentElement?.innerText || '').slice(0, 80) } }),
  title: document.title.slice(0, 200), path: location.origin === 'https://www.tiktok.com' ? location.pathname.slice(0, 200) : '',
  captcha: Boolean(document.querySelector('[class*="captcha" i], [id*="captcha" i]')),
})`
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let chrome = null
let idle
/** One browser for all pages, started when it is needed and closed when nobody asks for a while. */
const browser = () => {
  clearTimeout(idle)
  if (!chrome) {
    const mine = openChrome(() => { if (chrome === mine) chrome = null })
    chrome = mine
    mine.catch(() => { if (chrome === mine) chrome = null })
  }
  return chrome
}
const closeSoon = () => {
  clearTimeout(idle)
  idle = setTimeout(() => { chrome?.then(({ close }) => close(), () => {}); chrome = null }, IDLE_MS)
}

async function readPage(path) {
  return (await browser()).withPage(async (send, listen) => {
    let status = 0
    listen(({ method, params }) => { if (method === 'Network.responseReceived' && params.type === 'Document' && !status) status = params.response.status })
    await send('Network.enable')
    await send('Network.setBlockedURLs', { urls: ['*.mp4*', '*/video/tos/*', '*.jpeg*', '*.webp*', '*.image*'] })
    const until = Date.now() + PAGE_MS
    await send('Page.navigate', { url: `https://www.tiktok.com${path}` })
    let page = { path, title: '', captcha: false, videos: [] }
    while (Date.now() < until) {
      await wait(POLL_MS)
      const { result } = await send('Runtime.evaluate', { expression: READ }).catch(() => ({}))
      let seen
      try { seen = JSON.parse(result.value) } catch { continue }
      // about:blank, until TikTok answers.
      if (!status) continue
      page = { path: String(seen.path), title: String(seen.title), captcha: seen.captcha === true, videos: videosOf(seen.found) }
      const now = verdict({ ...page, status }, path)
      // Explore fills itself with videos about anything: nothing to wait for.
      if (now === 'ditolak' || (now === 'dialihkan' && page.path) || page.videos.length >= ENOUGH) break
    }
    return { status: status ? verdict({ ...page, status }, path) : 'kosong', videos: page.videos, why: page.captcha ? 'pemeriksaan manusia' : `HTTP ${status}` }
  })
}

let restUntil = 0
let restMs = REST_MS
const resting = () => Date.now() < restUntil
/** TikTok turned us away: nothing is asked for a while, longer each time. */
const rest = () => {
  // Two pages open at the same moment are turned away together: that is one refusal.
  if (resting()) return
  restUntil = Date.now() + restMs
  console.log(`TikTok menolak, berhenti bertanya ${restMs / 60_000} menit`)
  restMs = Math.min(REST_MAX_MS, restMs * 2)
}

/** The topic's own page, once more when it stays empty. */
async function search(topic) {
  const path = pageOf(topic)
  for (let turn = 0; turn < 2; turn++) {
    if (resting()) return { status: 'ditolak', videos: [] }
    const from = Date.now()
    const { status, videos, why } = await readPage(path)
    console.log(`${path} ${status} ${videos.length} video ${Date.now() - from} ms${status === 'ditolak' ? ` (${why})` : ''}`)
    if (status === 'ok') { restMs = REST_MS; return { status, videos } }
    if (status === 'ditolak') {
      rest()
      return { status, videos: [] }
    }
    if (status === 'dialihkan') break
  }
  return { status: 'kosong', videos: [] }
}

const cache = new Map()
const running = new Map()
/** At most `places` pieces of work at once; the others wait in line. `over`: nobody is left. */
const lane = (places, over = () => {}) => {
  const queue = []
  let busy = 0
  return {
    get full() { return queue.length >= QUEUE_MAX },
    async take(work) {
      if (busy >= places) await new Promise((resolve) => queue.push(resolve))
      else busy++
      try { return await work() } finally {
        // The place goes straight to the next one in line.
        const next = queue.shift()
        if (next) next()
        else if (!--busy) over()
      }
    },
  }
}
const pages = lane(TABS, closeSoon)
const films = lane(FILMS)

function answer(topic) {
  const key = slugOf(topic)
  const known = cache.get(key)
  if (known && known.until > Date.now()) return known.answer
  cache.delete(key)
  if (resting()) return { status: 'ditolak', videos: [] }
  if (running.has(key)) return running.get(key)
  if (pages.full) return null
  const work = pages.take(() => search(topic)).then((found) => {
    if (found.status === 'ditolak') return found
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value)
    cache.set(key, { answer: found, until: found.videos.length ? freshUntil(found.videos, Date.now(), CACHE_MS) : Date.now() + EMPTY_MS })
    return found
  }).finally(() => running.delete(key))
  running.set(key, work)
  return work
}

/** One refused video may be that video's own doing; this many in a row are TikTok's. */
const REFUSALS = 3
let refusals = 0

async function film(user, id, response) {
  if (resting()) return 'ditolak'
  if (films.full) return 'penuh'
  return films.take(async () => {
    if (response.destroyed || resting()) return 'ditolak'
    const from = Date.now()
    const { status } = await withFilm(user, id, async (path, bytes) => {
      response.writeHead(200, { 'content-type': 'video/mp4', 'content-length': bytes, connection: 'close' })
      // Whoever asked may hang up at the last byte, or before it: then there is nobody left to tell.
      await pipeline(createReadStream(path), response).catch(() => {})
    })
    console.log(`video ${id} ${status} ${Date.now() - from} ms`)
    refusals = status === 'ditolak' ? refusals + 1 : 0
    if (refusals >= REFUSALS) { refusals = 0; rest() }
    return status
  })
}

const server = createServer({ maxHeaderSize: 4096, requestTimeout: 5000 }, async (request, response) => {
  const reply = (code, body) => response.writeHead(code, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify(body))
  try {
    const url = new URL(request.url ?? '', 'http://tiktok')
    const topic = url.searchParams.get('q') ?? ''
    if (request.method === 'GET' && url.pathname === '/ambil') {
      const [user, id] = ['user', 'id'].map((name) => url.searchParams.get(name) ?? '')
      if (!isVideo(user, id)) return reply(400, { status: 'salah' })
      const status = await film(user, id, response)
      return status === 'ok' ? undefined : reply(status === 'penuh' ? 429 : status === 'ditolak' ? 403 : 404, { status })
    }
    if (request.method !== 'GET' || url.pathname !== '/cari') return reply(404, { status: 'salah' })
    if (topic.length > 100 || !pageOf(topic)) return reply(400, { status: 'salah' })
    const found = await answer(topic)
    return found ? reply(200, found) : reply(429, { status: 'penuh' })
  } catch (error) {
    console.error('pencarian gagal:', error instanceof Error ? error.message.slice(0, 200) : 'tidak diketahui')
    return response.headersSent ? response.destroy() : reply(502, { status: 'gagal' })
  }
})
server.maxConnections = 60
// systemd hands over the socket as file 3. Without one there is nothing to listen on: a port is never opened instead.
if (process.env.LISTEN_FDS !== '1') throw new Error('Jalankan lewat carousely-tiktok.socket')
server.listen({ fd: 3 }, () => console.log('siap'))
process.on('SIGTERM', () => { chrome?.then(({ close }) => close(), () => {}); setTimeout(() => process.exit(0), 300) })
