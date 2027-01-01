/** The project's fonts in the browser: the same Google Fonts files the server renders with. */
import type { VideoDoc } from '../../doc'
import { docFonts, fontCssUrl } from '../fonts'

const sheets = new Map<string, Promise<void>>()
const loading = new Map<string, Promise<void>>()
const loaded = new Set<string>()

/** Each stylesheet once; one that failed is asked for again next time. */
function loadStylesheet(url: string): Promise<void> {
  let pending = sheets.get(url)
  if (!pending) {
    pending = new Promise((done, fail) => {
      const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url })
      link.onload = () => done()
      link.onerror = () => { link.remove(); sheets.delete(url); fail(new Error('font stylesheet')) }
      document.head.append(link)
    })
    sheets.set(url, pending)
  }
  return pending
}

/**
 * Resolves once every font can be drawn, with whether any of them was new. A font that can't be had is asked for
 * again next time.
 */
export async function loadDocFontsInBrowser(doc: VideoDoc): Promise<boolean> {
  let fresh = false
  await Promise.all(docFonts(doc).map((need) => {
    const key = `${need.weight} ${need.name} ${need.sample}`
    fresh ||= !loaded.has(key)
    let pending = loading.get(key)
    if (!pending) {
      // The text itself and the Indonesian alphabet, so the subsets are fetched now and not mid-playback.
      pending = loadStylesheet(fontCssUrl(need))
        .then(() => document.fonts.load(`${need.weight} 48px "${need.name}"`, `AaBbCc 0123456789 .,!?${need.sample}`))
        .then(() => { loaded.add(key) })
      pending.catch(() => loading.delete(key))
      loading.set(key, pending)
    }
    return pending
  }))
  return fresh
}
