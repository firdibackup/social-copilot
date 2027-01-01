'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

interface Tip { text: string; keys?: string; at: DOMRect }

/**
 * The name of a tool with its shortcut, as soon as the pointer or the keyboard is on it. Takes the place of the
 * browser's own bubble for everything with a `title`; `data-keys` is the shortcut.
 */
export function Tips() {
  const box = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let held: { element: HTMLElement; title: string } | null = null
    let timer = 0
    let closedAt = 0
    const hide = () => { window.clearTimeout(timer); setTip(null) }
    const release = () => {
      if (!held) return
      hide()
      // A tool that got another name meanwhile keeps that.
      if (!held.element.title) held.element.title = held.title
      held = null
      closedAt = Date.now()
    }
    const take = (target: EventTarget | null) => {
      const on = target instanceof Element ? target : null
      const element = on?.closest<HTMLElement>('[title]')
      if (held?.element.contains(on) && (!element || !held.element.contains(element))) return
      release()
      if (!element?.title) return
      const { title } = element
      held = { element, title }
      element.removeAttribute('title')
      // From one tool to the next there is nothing to wait for.
      timer = window.setTimeout(() => setTip({ text: title, keys: element.dataset.keys, at: element.getBoundingClientRect() }), Date.now() - closedAt < 400 ? 60 : 350)
    }
    const over = (event: PointerEvent) => { if (event.pointerType !== 'touch') take(event.target) }
    const focus = (event: FocusEvent) => { if (event.target instanceof Element && event.target.matches(':focus-visible')) take(event.target) }
    document.addEventListener('pointerover', over)
    document.addEventListener('focusin', focus)
    document.addEventListener('focusout', release)
    document.documentElement.addEventListener('pointerleave', release)
    for (const away of ['pointerdown', 'keydown', 'scroll', 'wheel']) document.addEventListener(away, hide, { capture: true, passive: true })
    return () => {
      release()
      document.removeEventListener('pointerover', over)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('focusout', release)
      document.documentElement.removeEventListener('pointerleave', release)
      for (const away of ['pointerdown', 'keydown', 'scroll', 'wheel']) document.removeEventListener(away, hide, { capture: true })
    }
  }, [])

  useLayoutEffect(() => {
    const bubble = box.current
    if (!tip || !bubble) return
    // A popover lies over dialogs and the full screen too.
    bubble.showPopover()
    const { width, height } = bubble.getBoundingClientRect()
    const below = tip.at.bottom + 8 + height <= window.innerHeight
    bubble.style.left = `${Math.max(8, Math.min(tip.at.left + tip.at.width / 2 - width / 2, window.innerWidth - width - 8))}px`
    bubble.style.top = `${below ? tip.at.bottom + 8 : Math.max(8, tip.at.top - height - 8)}px`
    return () => bubble.hidePopover()
  }, [tip])

  return (
    <div ref={box} popover="manual" aria-hidden="true" className="pointer-events-none fixed inset-auto m-0 max-w-72 rounded-lg border border-[#fff]/10 bg-[#171827] px-2.5 py-1.5 text-xs leading-snug font-medium text-[#fff] shadow-[0_4px_16px_rgb(0_0_0/0.3)]">
      <span className="flex items-center gap-2">
        {tip?.text}
        {tip?.keys && <kbd className="shrink-0 rounded bg-[#fff]/18 px-1.5 py-0.5 font-sans text-[11px] font-semibold whitespace-nowrap">{tip.keys}</kbd>}
      </span>
    </div>
  )
}
