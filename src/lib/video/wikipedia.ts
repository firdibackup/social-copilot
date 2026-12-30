import 'server-only'
import { USER_AGENT } from '../commons'
import { describeError } from '../errors'
import { clip } from '../script-options'
import { fetchPublic } from '../web-fetch'

/** What the Indonesian Wikipedia tells of a subject: a short film names a thing and rarely explains it. */
export interface Background { title: string; text: string }

const API = 'https://id.wikipedia.org/w/api.php'
const TEXT_MAX = 4000
const MAX_BYTES = 1024 * 1024
/** Shorter than this it is a stub or a list of other articles. */
const TEXT_MIN = 300

const plain = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `

/** Wikimedia answers a program only when it says whose it is. */
async function ask(params: Record<string, string>): Promise<{ query?: { search?: { title?: unknown }[]; pages?: { title?: unknown; extract?: unknown; pageprops?: { disambiguation?: unknown } }[] } }> {
  const { bytes } = await fetchPublic(`${API}?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`, MAX_BYTES, { userAgent: USER_AGENT })
  return JSON.parse(new TextDecoder().decode(bytes))
}

/**
 * The article on `subject`, or null: only one whose name, without what stands in its brackets, is said in `about`, so a
 * reel never gets the background of something that merely sounds alike. Never fails: the reel goes on without it.
 */
export async function backgroundOn(subject: string, about: string): Promise<Background | null> {
  if (!subject.trim()) return null
  try {
    const { query } = await ask({ action: 'query', list: 'search', srlimit: '3', srsearch: subject.slice(0, 120) })
    const said = plain(`${subject} ${about}`)
    const title = (query?.search ?? []).map((hit) => String(hit.title ?? '')).find((name) => {
      const own = plain(name.replace(/\s*\([^)]*\)/g, ''))
      return own.trim().length > 2 && said.includes(own)
    })
    if (!title) return null
    const [page] = (await ask({ action: 'query', prop: 'extracts|pageprops', explaintext: '1', redirects: '1', titles: title })).query?.pages ?? []
    // Headings and the lists under the last ones are no material.
    const text = String(page?.extract ?? '').split(/\n==\s*(?:Lihat pula|Referensi|Pranala luar|Catatan|Galeri)\b/i)[0].replace(/^=+.*=+$/gm, '').replace(/\s*\n\s*/g, '\n').trim()
    return text.length >= TEXT_MIN && page.pageprops?.disambiguation === undefined ? { title, text: clip(text, TEXT_MAX) } : null
  } catch (error) {
    console.error('[video] latar dari Wikipedia gagal diambil:', describeError(error))
    return null
  }
}
