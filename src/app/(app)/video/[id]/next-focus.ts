/**
 * Call it before the selected things leave the timeline: when the keyboard was on one of them, it goes on to the next on
 * the same row, else the one before it, else whatever is left.
 */
export function keepFocus(): void {
  const items = [...document.querySelectorAll<HTMLButtonElement>('button[data-item]')]
  const last = items.findLastIndex((item) => item.getAttribute('aria-pressed') === 'true')
  if (last < 0) return
  const row = (item: HTMLElement) => item.closest('[role="group"]')
  const near = [...items.slice(last + 1), ...items.slice(0, last).toReversed()]
  const order = [...near.filter((item) => row(item) === row(items[last])), ...near]
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const now = document.activeElement
    if (now && now !== document.body && !now.matches(':disabled')) return
    order.find((item) => item.isConnected)?.focus()
  }))
}
