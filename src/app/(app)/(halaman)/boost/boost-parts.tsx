/** What the tabs of Boost FYP share. */

export function relative(iso: string, now: number, locale: string): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000)
  const format = new Intl.RelativeTimeFormat(locale === 'en' ? 'en' : 'id', { numeric: 'auto', style: 'short' })
  if (Math.abs(minutes) < 60) return format.format(Math.min(0, minutes), 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return format.format(hours, 'hour')
  return format.format(Math.round(hours / 24), 'day')
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-sm font-medium transition-colors ${
        active ? 'border-ink bg-ink text-white' : 'border-hairline bg-white text-ink hover:border-ink/40'}`}>
      {children}
    </button>
  )
}

export const Failure = ({ text }: { text: string }) => <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{text}</p>
