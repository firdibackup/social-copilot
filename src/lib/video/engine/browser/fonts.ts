/** The project's fonts in the browser: the same Google Fonts files the server renders with. */
import type { VideoDoc } from '../../doc'
import { docFonts, fontCssUrl } from '../fonts'

const loading = new Map<string, Promise<void>>()
const loaded = new Set<string>()

function loadStylesheet(url: string): Promise<void> {
  return new Promise((done, fail) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url })
    link.onload = () => done()
    link.onerror = () => { link.remove(); fail(new Error('font stylesheet')) }
    document.head.append(link)
  })
}

/**
 * Resolves once every font can be drawn, with whether any of them was new. A font that can't be had is asked for
 * again next time.
 */
export async function loadDocFontsInBrowser(doc: VideoDoc): Promise<boolean> {
  let fresh = false
  await Promise.all(docFonts(doc).map((need) => {
    const key = `${need.weight} ${need.name}`
    fresh ||= !loaded.has(key)
    let pending = loading.get(key)
    if (!pending) {
      // The sample covers Indonesian text, so the subsets it needs are fetched now and not mid-playback.
      pending = loadStylesheet(fontCssUrl(need))
        .then(() => document.fonts.load(`${need.weight} 48px "${need.name}"`, 'AaBbCc 0123456789 .,!?'))
        .then(() => { loaded.add(key) })
      pending.catch(() => loading.delete(key))
      loading.set(key, pending)
    }
    return pending
  }))
  return fresh
}
