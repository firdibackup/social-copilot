/** The first element on screen for a data-tour value: the sidebar's on a desktop, the bottom bar's on a phone. */
export function findTourTarget(target: string): HTMLElement | null {
  if (!target) return null
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`)) {
    if (element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden') return element
  }
  return null
}
