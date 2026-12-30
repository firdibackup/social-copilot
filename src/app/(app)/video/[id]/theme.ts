import { useSyncExternalStore } from 'react'

const KEY = 'carousely.video.theme'
export type Theme = 'dark' | 'light'

let chosen: Theme | null = null
const watchers = new Set<() => void>()
const read = (): Theme => {
  if (!chosen) {
    try { chosen = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark' } catch { chosen = 'dark' }
  }
  return chosen
}
const watch = (changed: () => void) => { watchers.add(changed); return () => { watchers.delete(changed) } }

/** The colours of the editor, dark until the owner picks the light ones; this browser remembers it. */
export const useTheme = () => useSyncExternalStore(watch, read, () => 'dark' as const)

export function switchTheme() {
  chosen = read() === 'dark' ? 'light' : 'dark'
  try { localStorage.setItem(KEY, chosen) } catch { /* Without storage it only lasts until the page is left. */ }
  watchers.forEach((changed) => changed())
}
