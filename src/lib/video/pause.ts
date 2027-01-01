/** Waits, or throws as soon as the job is stopped. On its own so that tests don't have to sit it out. */
export const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason)
  const stop = () => (clearTimeout(timer), reject(signal.reason))
  const timer = setTimeout(() => (signal.removeEventListener('abort', stop), resolve()), ms)
  signal.addEventListener('abort', stop, { once: true })
})
