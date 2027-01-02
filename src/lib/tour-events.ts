/** What the page under a tour needs to know of it: which part it points at now, and when it ends (null). */
const EVENT = 'carousely:tur'
let current: string | null = null

export function tellTourStep(target: string | null) {
  if (target === current) return
  current = target
  window.dispatchEvent(new CustomEvent(EVENT, { detail: target }))
}

export function onTourStep(listener: (target: string | null) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<string | null>).detail)
  window.addEventListener(EVENT, handle)
  return () => window.removeEventListener(EVENT, handle)
}

export const tourOnShow = () => current !== null
