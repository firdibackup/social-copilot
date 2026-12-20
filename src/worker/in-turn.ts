/**
 * One look at a queue at a time, however many slots serve it: the free slots line up behind it, and the next one looks
 * as soon as a job is handed out. Every slot looking on its own sent some 15 requests a second to the small database
 * server with nothing to do. Null once the worker is stopping; a failed look goes to the slot that made it.
 */
export function inTurn<T>(claim: () => Promise<T | null>, idle: () => Promise<void>, stopping: () => boolean): () => Promise<T | null> {
  let last: Promise<unknown> = Promise.resolve()
  const look = async () => {
    while (!stopping()) {
      const job = await claim()
      if (job) return job
      await idle()
    }
    return null
  }
  return () => {
    const turn = last.then(look)
    last = turn.catch(() => undefined)
    return turn
  }
}
