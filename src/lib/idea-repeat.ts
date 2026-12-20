/** Words that say nothing about the subject of a title. */
const FILLER = new Set(
  'yang dan atau untuk di ke dari dengan ini itu kamu kami kita aku saya apa kenapa mengapa bagaimana cara saat jadi bisa ada tidak lebih buat the a an of to in for and or your you is are how why what with'.split(' '),
)

const subject = (title: string) =>
  new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word && !FILLER.has(word)))

/** Enough shared words to be the same idea said again, not just the same product. */
const MIN_SHARED = 3
const MIN_SHARE = 0.6

/** Whether a title says again what one of `existing` already says. Pure. */
export function isRepeat(title: string, existing: readonly string[]): boolean {
  const words = subject(title)
  if (words.size === 0) return false
  return existing.some((other) => {
    const known = subject(other)
    const shared = [...words].filter((word) => known.has(word)).length
    if (shared === words.size && shared === known.size) return true
    return shared >= MIN_SHARED && shared / Math.min(words.size, known.size) >= MIN_SHARE
  })
}
