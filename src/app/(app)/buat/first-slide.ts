import { useEffect, useRef } from 'react'

/** Scrolled further than this by hand: whoever did so is looking at something. */
const MOVED_PX = 8
/** Slide 1 in the list of slide-cards.tsx. */
export const FIRST_SLIDE = 'data-first-slide'

/**
 * Slides that were just written come into sight by themselves, once: not those of an old draft, not for someone who
 * scrolled or is typing meanwhile, and not while Slide 1 can be read in full already.
 */
export function useFirstSlideInSight(writing: boolean, ready: boolean) {
  const page = useRef<HTMLDivElement>(null)
  const waiting = useRef(false)
  const moved = useRef(false)

  useEffect(() => {
    if (writing) {
      waiting.current = true
      moved.current = false
      return
    }
    if (!ready || !waiting.current) return
    waiting.current = false
    const frame = requestAnimationFrame(() => {
      const box = page.current
      const slide = box?.querySelector(`[${FIRST_SLIDE}]`)
      if (!box || !slide || moved.current || isTyping(document.activeElement)) return
      const seen = box.getBoundingClientRect()
      const at = slide.getBoundingClientRect()
      if (at.top >= seen.top && at.bottom <= seen.bottom) return
      // From the design of all slides, which stands right above Slide 1.
      const top = box.querySelector('[data-tour=desain]') ?? slide
      top.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [writing, ready])

  return {
    page,
    noticeScroll: () => { if (waiting.current && (page.current?.scrollTop ?? 0) > MOVED_PX) moved.current = true },
  }
}

const isTyping = (element: Element | null) => element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'file'].includes(element.type))
