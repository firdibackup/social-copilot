import { pause } from './pause'

/** What Wikimedia recommends when it doesn't say how long. */
const FIRST_MS = 5_000
const LONGEST_MS = 60_000

/**
 * How long a busy service is waited for: at least what it asks, longer after every refusal, and never past `until`. Each
 * service has its own, so that one that is down doesn't slow the asking of another.
 */
export class Patience {
  #fails = 0
  constructor(readonly until: number, private readonly signal: AbortSignal, private readonly onWait: () => void = () => {}) {}

  get leftMs(): number { return Math.max(0, this.until - Date.now()) }
  get over(): boolean { return this.leftMs === 0 }

  /** Whether the last question was never answered. */
  get failing(): boolean { return this.#fails > 0 }

  /** It answered: the next refusal starts with a short wait again. */
  answered(): void { this.#fails = 0 }

  /** How long to leave it alone after one more refusal. */
  refused(askedMs = 0): number { return Math.max(askedMs, Math.min(LONGEST_MS, FIRST_MS * 2 ** this.#fails++)) }

  /** Waits that long; false, at once, when that is not before `until`. */
  async sit(ms: number, until = this.until): Promise<boolean> {
    if (Date.now() + ms >= Math.min(until, this.until)) return false
    if (ms > 0) {
      this.onWait()
      await pause(ms, this.signal)
    }
    return true
  }
}
