import { useEffect, useEffectEvent } from 'react'

/** React's paste event as well as the browser's own. */
export interface PasteEvent {
  clipboardData: DataTransfer | null
  preventDefault: () => void
}

const LINK = /^(?:https?|file|blob|data):\S+$/i
const MARKUP = /<(style|script|title)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[^>]*>|&nbsp;/gi

/**
 * The images in what was pasted, or null when it is text. A copied picture often brings its address, file name or an
 * `<img>` along and is still a picture; text copied from a document can carry a picture of itself, and stays text.
 * Empty: a picture was copied from a page, but only as a link to it.
 */
export function pastedImages({ clipboardData }: PasteEvent): File[] | null {
  if (!clipboardData) return null
  const images = Array.from(clipboardData.files).filter((file) => file.type.startsWith('image/'))
  const text = clipboardData.getData('text/plain').trim()
  const html = clipboardData.getData('text/html')
  const onlyPicture = /<img\b/i.test(html) && html.replace(MARKUP, '').trim() === ''
  if (images.length === 0) return onlyPicture && text === '' ? [] : null
  const names = new Set(images.map((file) => file.name))
  const named = text.split(/[\r\n]+/).every((line) => names.has(line.trim()))
  return text === '' || onlyPicture || named || LINK.test(text) ? images : null
}

/** Pasting while nothing is being typed in: what was copied elsewhere has to go somewhere, as if its box had the cursor. */
export function usePagePaste(onPaste: (event: PasteEvent) => void, on = true) {
  const paste = useEffectEvent((event: ClipboardEvent) => {
    const target = event.target instanceof Element ? event.target : null
    if (event.defaultPrevented || target?.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return
    onPaste(event)
  })
  useEffect(() => {
    if (!on) return
    const listen = (event: ClipboardEvent) => paste(event)
    document.addEventListener('paste', listen)
    return () => document.removeEventListener('paste', listen)
  }, [on])
}
