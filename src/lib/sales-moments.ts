/*
 * Momen jualan for Ide Konten: the dates Indonesian shoppers buy around, nearest first. Client-safe and pure; the
 * names and prompts are in messages (ideas.moment.<key>).
 *
 * Fixed dates repeat every year. Twin dates (2.2 … 11.11) are the marketplaces' monthly promos; 12.12 is Harbolnas.
 * Gajian is the 25th, when most salaries land. Lunar holidays move every year, so they are listed per year, and the
 * Islamic ones are estimates until the government fixes the date (shown as "perkiraan").
 */

export type MomentKey =
  | 'newYear' | 'promo11' | 'valentine' | 'womensDay' | 'kartini' | 'education' | 'childrensDay' | 'independence'
  | 'customerDay' | 'batik' | 'youthPledge' | 'teachersDay' | 'blackFriday' | 'harbolnas' | 'mothersDay' | 'christmas'
  | 'newYearsEve' | 'twinDate' | 'payday' | 'lunarNewYear' | 'ramadan' | 'eidFitr' | 'eidAdha'

export interface SalesMoment {
  key: MomentKey
  emoji: string
  /** Local date, YYYY-MM-DD. */
  date: string
  /** Twin date month (2–11) or payday month (1–12), for the name. */
  month?: number
  /** Moves with the moon and isn't fixed yet. */
  approximate?: boolean
}

const FIXED: { key: MomentKey; emoji: string; month: number; day: number }[] = [
  { key: 'newYear', emoji: '🎆', month: 1, day: 1 },
  { key: 'promo11', emoji: '🏷️', month: 1, day: 1 },
  { key: 'valentine', emoji: '💝', month: 2, day: 14 },
  { key: 'womensDay', emoji: '👩', month: 3, day: 8 },
  { key: 'kartini', emoji: '🌸', month: 4, day: 21 },
  { key: 'education', emoji: '🎓', month: 5, day: 2 },
  { key: 'childrensDay', emoji: '🧒', month: 7, day: 23 },
  { key: 'independence', emoji: '🇮🇩', month: 8, day: 17 },
  { key: 'customerDay', emoji: '🤝', month: 9, day: 4 },
  { key: 'batik', emoji: '👘', month: 10, day: 2 },
  { key: 'youthPledge', emoji: '✊', month: 10, day: 28 },
  { key: 'teachersDay', emoji: '🍎', month: 11, day: 25 },
  { key: 'harbolnas', emoji: '🛍️', month: 12, day: 12 },
  { key: 'mothersDay', emoji: '💐', month: 12, day: 22 },
  { key: 'christmas', emoji: '🎄', month: 12, day: 25 },
  { key: 'newYearsEve', emoji: '🎉', month: 12, day: 31 },
]

/** Imlek, Idulfitri and Iduladha 2027 are in the SKB 3 Menteri; the start of Ramadan is an estimate until the sidang isbat. */
const LUNAR: { key: MomentKey; emoji: string; date: string; approximate?: boolean }[] = [
  { key: 'lunarNewYear', emoji: '🧧', date: '2027-02-06' },
  { key: 'ramadan', emoji: '🌙', date: '2027-02-08', approximate: true },
  { key: 'eidFitr', emoji: '🕌', date: '2027-03-10' },
  { key: 'eidAdha', emoji: '🐐', date: '2027-05-17' },
  { key: 'lunarNewYear', emoji: '🧧', date: '2028-01-26' },
]

/** Each moment has three ready angles (`moment.<key>.angles.a1–a3`); the one the owner picks becomes the idea. */
export const MOMENT_ANGLES = ['a1', 'a2', 'a3'] as const
export type MomentAngle = (typeof MOMENT_ANGLES)[number]
export const isMomentAngle = (value: unknown): value is MomentAngle => MOMENT_ANGLES.includes(value as MomentAngle)

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`

/** The fourth Friday of November, the day after the US Thanksgiving. */
function blackFriday(year: number): string {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay()
  const firstFriday = 1 + ((5 - first + 7) % 7)
  return iso(year, 11, firstFriday + 21)
}

/** Today's date in Jakarta, YYYY-MM-DD. */
export function jakartaDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Whole days from one YYYY-MM-DD to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

/** The moments from today (Jakarta) up to `days` ahead, nearest first, at most `max`. */
export function upcomingMoments(now: Date, days = 60, max = 8): SalesMoment[] {
  const today = jakartaDate(now)
  const year = Number(today.slice(0, 4))
  const all: SalesMoment[] = []
  for (const y of [year, year + 1]) {
    for (const moment of FIXED) all.push({ key: moment.key, emoji: moment.emoji, date: iso(y, moment.month, moment.day) })
    for (let month = 2; month <= 11; month++) all.push({ key: 'twinDate', emoji: '🏷️', date: iso(y, month, month), month })
    for (let month = 1; month <= 12; month++) all.push({ key: 'payday', emoji: '💰', date: iso(y, month, 25), month })
    all.push({ key: 'blackFriday', emoji: '🖤', date: blackFriday(y) })
  }
  all.push(...LUNAR)
  return all
    .filter((moment) => {
      const ahead = daysBetween(today, moment.date)
      return ahead >= 0 && ahead <= days
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, max)
}
