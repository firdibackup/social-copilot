/** Undo and redo over any value. Pure. */
export interface History<T> {
  past: readonly T[]
  present: T
  future: readonly T[]
  /** Steps with the same tag right after each other (one drag, one slider) are undone as one. */
  tag: string | null
}
const MAX_STEPS = 100

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [], tag: null })

export function step<T>(history: History<T>, next: T, tag: string | null = null): History<T> {
  if (next === history.present) return history
  if (tag !== null && tag === history.tag) return { ...history, present: next, future: [] }
  return { past: [...history.past, history.present].slice(-MAX_STEPS), present: next, future: [], tag }
}

export function undo<T>(history: History<T>): History<T> {
  if (!history.past.length) return history
  return { past: history.past.slice(0, -1), present: history.past[history.past.length - 1], future: [history.present, ...history.future], tag: null }
}

export function redo<T>(history: History<T>): History<T> {
  if (!history.future.length) return history
  return { past: [...history.past, history.present], present: history.future[0], future: history.future.slice(1), tag: null }
}
