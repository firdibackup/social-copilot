/**
 * What goes into a TikTok address and what comes out of a TikTok page. Everything read from the page is a stranger's
 * text: only these shapes leave the service.
 */

/** A topic as TikTok writes it in an address: letters, digits and dashes only, so no topic can lead anywhere else. */
export function slugOf(topic) {
  const words = String(topic).normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').match(/[a-z0-9]+/g) ?? []
  return words.slice(0, 8).join('-').slice(0, 60).replace(/-+$/, '')
}

/**
 * The page for a topic, null for none. TikTok's robots.txt leaves it open to everyone, its search page not. Hashtag pages
 * are open too, but there TikTok asks for a person (29 Dec 2026), so they are left alone.
 */
export function pageOf(topic) {
  const slug = slugOf(topic)
  return slug.length < 2 ? null : `/discover/${slug}`
}

/** Chrome resolves no other name, whatever a page asks for. */
export const HOSTS = ['tiktok.com', '*.tiktok.com', '*.tiktokcdn.com', '*.tiktokcdn-us.com', '*.tiktokcdn-eu.com', '*.tiktokv.com', '*.ttwstatic.com', '*.ibytedtos.com', '*.byteoversea.com']
export const RESOLVER_RULES = ['MAP * ~NOTFOUND', ...HOSTS.map((host) => `EXCLUDE ${host}`)].join(' , ')

/** A video as it is asked for: nothing in it can change the address it becomes. */
export const isVideo = (user, id) => /^[\w.-]{1,40}$/.test(user) && /^\d{15,20}$/.test(id)
/** A short clip is a few megabytes; the video process takes no more either. */
export const MAX_BYTES = 40 * 1024 * 1024

const THUMB_HOST = /^[a-z0-9-]+\.tiktokcdn(?:-us|-eu)?\.com$/
export function thumbOf(value) {
  if (typeof value !== 'string' || value.length > 2000 || !URL.canParse(value)) return null
  const url = new URL(value)
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && THUMB_HOST.test(url.hostname) ? url.href : null
}

/** The alt text of a thumbnail is "13.9K Likes, 200 Comments. TikTok video from Name (@name): “caption”. sound". */
const caption = (value) => {
  const text = String(value ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  return (text.match(/TikTok video from [^:]*: ?[“"](.*?)[”"](?:\.|$)/)?.[1] ?? text).slice(0, 300).trim()
}

const SHOWN = /^\s*(\d{1,9}(?:\.\d{1,2})?)([KMB]?)\s*(?:\n|$)/
const LIKES = /(\d{1,9}(?:\.\d{1,2})?)([KMB]?) Likes?\b/
const COMMENTS = /(\d{1,9}(?:\.\d{1,2})?)([KMB]?) Comments?\b/

/** "13.9K" as a number, null when the page doesn't say. */
const countOf = (value, pattern) => {
  const [, digits, scale = ''] = String(value ?? '').match(pattern) ?? []
  return digits ? Math.round(Number(digits) * { '': 1, K: 1e3, M: 1e6, B: 1e9 }[scale]) : null
}

/** The videos of one page, checked one by one; what doesn't look like a TikTok video is left out. */
export function videosOf(found, max = 20) {
  const videos = new Map()
  for (const one of Array.isArray(found) ? found.slice(0, 200) : []) {
    const [, user, id] = String(one?.href ?? '').match(/^https:\/\/www\.tiktok\.com\/@([\w.-]{1,40})\/video\/(\d{15,20})(?:[?#]|$)/) ?? []
    const thumb = thumbOf(one?.thumb)
    if (!id || !thumb || videos.has(id) || videos.size >= max) continue
    // The likes stand on the cover's first line. In the description only what comes before "TikTok video from" is TikTok's:
    // a caption may claim any number.
    const numbers = String(one.alt ?? '').split('TikTok video from')[0].slice(0, 100)
    videos.set(id, { id, user, caption: caption(one.alt), thumb, likes: countOf(one.shown, SHOWN) ?? countOf(numbers, LIKES), comments: countOf(numbers, COMMENTS) })
  }
  return [...videos.values()]
}

/** What a loaded page means. A topic TikTok doesn't know ends on Explore, which is about anything. */
export function verdict({ path, title, status, captcha, videos }, asked) {
  if (captcha || [401, 403, 429].includes(status)) return 'ditolak'
  if (/^explore\b/i.test(title) || path.split('/')[1] !== asked.split('/')[1]) return 'dialihkan'
  return videos.length ? 'ok' : 'kosong'
}

/** How long an answer may be handed out again: the thumbnails' signed addresses end by themselves. */
export function freshUntil(videos, now, ttlMs) {
  const ends = videos.map(({ thumb }) => Number(new URL(thumb).searchParams.get('x-expires')) * 1000).filter((ms) => ms > 0)
  return Math.min(now + ttlMs, ...ends.map((ms) => ms - 30 * 60_000))
}
