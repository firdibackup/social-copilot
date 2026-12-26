'use client'

import { useEffect, useRef } from 'react'
import { VIDEO_FPS } from '@/lib/video/doc'
import type { Editor } from './editor-context'

/** The keys of the editor. Named as in KeyboardEvent.key, with "mod+" for Ctrl or ⌘. */
export function shortcuts({ toggle, actions, undo, redo, seek, playhead, total }: Editor): Record<string, () => void> {
  return {
    ' ': toggle, Delete: actions.remove, Backspace: actions.remove, s: actions.split, 'mod+d': actions.copy,
    'mod+z': undo, 'mod+shift+z': redo, 'mod+y': redo,
    ArrowLeft: () => seek(Math.max(0, playhead.get() - 1000 / VIDEO_FPS)), ArrowRight: () => seek(Math.min(total, playhead.get() + 1000 / VIDEO_FPS)),
  }
}

/** Keys work unless something is being typed or a control needs the key itself. */
export function useShortcuts(keys: Record<string, () => void>, on: boolean) {
  const now = useRef(keys)
  useEffect(() => { now.current = keys })
  useEffect(() => {
    if (!on) return
    const press = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"], [role="listbox"]')) return
      if (event.key === ' ' && target?.closest('button:not([data-item]), a')) return
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const action = now.current[`${mod ? 'mod+' : ''}${mod && event.shiftKey ? 'shift+' : ''}${key}`]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [on])
}
