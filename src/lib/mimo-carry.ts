/**
 * Text the owner takes from Buat into a new chat with Mimo. It travels in this tab's own storage, never in the page's
 * address: a link from somebody else must not be able to put words in the box. Mimo shows it unsent.
 */
const KEYS = { mimo: 'carousely:ke-mimo', topic: 'carousely:topik-ditinggal' } as const

/** What the browser would not store (blocked or full): it lasts until the page is reloaded. */
const unstored = new Map<string, string>()

function put(key: string, text: string) {
  unstored.delete(key)
  try {
    window.sessionStorage.setItem(key, text)
  } catch {
    unstored.set(key, text)
  }
}

/** Reads once. */
function take(key: string): string | null {
  let text = unstored.get(key) ?? null
  unstored.delete(key)
  try {
    text ??= window.sessionStorage.getItem(key)
    window.sessionStorage.removeItem(key)
  } catch { /* blocked: only what this page remembers */ }
  return text?.trim() ? text : null
}

/** Call right before opening a new chat (NEW_CHAT_HREF); `scope` is the user and the account. */
export function carryToMimo(scope: string, text: string) {
  put(`${KEYS.mimo}:${scope}`, text)
  leaveTopic(scope, text)
}

/** Call before leaving Buat's start for anywhere else: the topic is there again on the way back. */
export const leaveTopic = (scope: string, text: string) => put(`${KEYS.topic}:${scope}`, text)

/** Where the topic waits during the Instagram login, which puts the user on another account. */
export const topicOwner = (scope: string) => scope.split(':')[0]

export const takeForMimo = (scope: string) => take(`${KEYS.mimo}:${scope}`)
/** The topic as it was when the owner left for Mimo, for when they come back and the page had to start over. */
export const takeLeftTopic = (scope: string) => take(`${KEYS.topic}:${scope}`) ?? take(`${KEYS.topic}:${topicOwner(scope)}`)

/** Carried text goes after what already waits in the box, once. */
export function joinCarried(box: string, carried: string): string {
  if (!box.trim()) return carried
  return box.includes(carried.trim()) ? box : `${box.trimEnd()}\n${carried}`
}
