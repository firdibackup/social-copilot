'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { FRAME_MS, frameAtOrAfter } from '@/lib/video/engine/arrange'
import { clipSpans } from '@/lib/video/timeline'
import type { Editor } from './editor-context'

/**
 * The keys that play and travel. Named as in KeyboardEvent.key, with "mod+" for Ctrl or ⌘, "alt+" and "shift+".
 * The keys that change things are the timeline's, which can also say why nothing happened.
 */
export function shortcuts({ doc, toggle, undo, redo, seek, playhead, total, locked, openFinish }: Editor): Record<string, () => void> {
  const end = Math.max(0, total - FRAME_MS)
  const step = (ms: number) => () => seek(Math.max(0, Math.min(end, playhead.get() + ms)))
  /** To the cut before or after the playhead, or the start or the end. */
  const cut = (by: -1 | 1) => () => {
    const now = playhead.get()
    const cuts = [0, ...clipSpans(doc).map((span) => frameAtOrAfter(span.startMs)), end]
    seek(Math.min(end, (by < 0 ? cuts.findLast((ms) => ms < now - 1) : cuts.find((ms) => ms > now + 1)) ?? now))
  }
  return {
    ' ': toggle, 'mod+z': undo, 'mod+shift+z': redo, 'mod+y': redo,
    ArrowLeft: step(-FRAME_MS), ArrowRight: step(FRAME_MS), 'shift+ArrowLeft': step(-1000), 'shift+ArrowRight': step(1000),
    ArrowUp: cut(-1), ArrowDown: cut(1), Home: () => seek(0), End: () => seek(end), 'mod+e': () => { if (total && !locked) openFinish('download') },
  }
}

function keyName(event: KeyboardEvent): string {
  const mod = event.metaKey || event.ctrlKey
  // Shift with a digit types a different sign on every layout; the key itself is what counts.
  if (!mod && event.shiftKey && event.code === 'Digit1') return 'shift+1'
  if (!mod && !event.altKey && event.shiftKey && event.code === 'KeyZ') return 'shift+z'
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (mod) return event.altKey ? '' : key === '+' || key === '=' ? 'mod+=' : `mod+${event.shiftKey ? 'shift+' : ''}${key}`
  // On a Mac Alt with a letter types a sign, so there too the key itself is what counts.
  const letter = /^Key([A-Z])$/.exec(event.code)?.[1].toLowerCase()
  const bracket = { BracketLeft: '[', BracketRight: ']' }[event.code]
  if (event.altKey) return bracket ? `alt+${bracket}` : letter ? `alt+${event.shiftKey ? 'shift+' : ''}${letter}` : `alt+${key}`
  return event.shiftKey && key.length > 1 ? `shift+${key}` : key
}

/** Keys work unless something is being typed or a control needs the key itself. */
export function useShortcuts(keys: Record<string, () => void>, on: boolean) {
  const now = useRef(keys)
  useEffect(() => { now.current = keys })
  useEffect(() => {
    if (!on) return
    const press = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || target?.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"], [role="menu"], [role="listbox"]')) return
      if (event.key === ' ' && target?.closest('button:not([data-item]), a')) return
      const key = keyName(event)
      const action = now.current[key]
      // Marked text on the page is what the owner means to copy then.
      if (!action || (/^mod\+[cx]$/.test(key) && getSelection()?.toString())) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [on])
}

const never = () => () => {}

/** How the command key is written on this computer. The server, which cannot know, writes Ctrl. */
export const useModKey = () => useSyncExternalStore(never, () => (navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'), () => 'Ctrl')
