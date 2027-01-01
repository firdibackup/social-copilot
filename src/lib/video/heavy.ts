import 'server-only'

let last: Promise<unknown> = Promise.resolve()

/** One render, video conversion or transcription at a time in this process: two together outgrow its 1 GB. */
export function heavy<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  const turn = last.then(() => {
    signal.throwIfAborted()
    return work()
  })
  last = turn.catch(() => undefined)
  return turn
}
