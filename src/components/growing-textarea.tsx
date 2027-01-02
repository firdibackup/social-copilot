'use client'

import { useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react'

/** How much of what can be seen the text may take before it scrolls inside its box. */
const MAX_SHARE = 0.4
/** Less than this is the browser's own bar, not a keyboard. */
const KEYBOARD_MIN_PX = 80

interface GrowingTextareaProps extends Omit<ComponentProps<'textarea'>, 'ref'> {
  ref?: RefObject<HTMLTextAreaElement | null>
}

/** A text box as tall as what is in it, from `rows` up to 40% of the screen that is left above a phone's keyboard. */
export function GrowingTextarea({ ref, className = '', ...props }: GrowingTextareaProps) {
  const own = useRef<HTMLTextAreaElement>(null)
  const field = ref ?? own

  useLayoutEffect(() => { fit(field.current) }, [field, props.value])
  useEffect(() => {
    const box = field.current
    if (!box) return
    const again = () => fit(box)
    let width = box.clientWidth
    // Another width wraps the text anew; a box shown after it was hidden gets its first width here.
    const watch = new ResizeObserver(() => {
      if (box.clientWidth === width) return
      width = box.clientWidth
      again()
    })
    watch.observe(box)
    visualViewport?.addEventListener('resize', again)
    return () => {
      watch.disconnect()
      visualViewport?.removeEventListener('resize', again)
    }
  }, [field])

  return <textarea ref={field} {...props} className={`resize-none ${className}`} />
}

function fit(box: HTMLTextAreaElement | null) {
  if (!box) return
  const at = box.scrollTop
  box.style.height = 'auto'
  const most = Math.round((visualViewport?.height ?? innerHeight) * MAX_SHARE)
  box.style.overflowY = box.scrollHeight > most ? 'auto' : 'hidden'
  box.style.height = `${Math.min(box.scrollHeight, most)}px`
  box.scrollTop = at
}

/**
 * Keeps the bottom of a box above a phone's keyboard, which covers the page instead of making it smaller. The box ends
 * at the bottom of the screen; `data-keyboard` is on it while a keyboard is open.
 */
export function useAboveKeyboard(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = visualViewport
    if (!view) return
    const place = () => {
      const box = ref.current
      if (!box) return
      // Zoomed in with two fingers the seen part is smaller too, without a keyboard.
      const covered = view.scale > 1.01 ? 0 : Math.round(box.getBoundingClientRect().bottom - view.offsetTop - view.height)
      const open = covered > KEYBOARD_MIN_PX
      box.style.paddingBottom = open ? `${covered}px` : ''
      box.toggleAttribute('data-keyboard', open)
    }
    view.addEventListener('resize', place)
    view.addEventListener('scroll', place)
    return () => {
      view.removeEventListener('resize', place)
      view.removeEventListener('scroll', place)
    }
  }, [ref])
}
