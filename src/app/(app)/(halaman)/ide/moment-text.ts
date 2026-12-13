import type { MomentKey, SalesMoment } from '@/lib/sales-moments'

type MomentMessage = `moment.${MomentKey}.${'name' | 'prompt'}`
/** The `ideas` translator, on the server or in the browser. */
type Translate = (key: MomentMessage, values?: Record<string, string | number>) => string

/** A moment's name, prompt and date as the owner reads them. */
export function momentText(t: Translate, moment: SalesMoment, locale: string) {
  const tag = locale === 'en' ? 'en-GB' : 'id-ID'
  const at = new Date(`${moment.date}T12:00:00+07:00`)
  const values = {
    month: moment.month ?? 0,
    monthName: new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'Asia/Jakarta' }).format(at),
  }
  return {
    name: t(`moment.${moment.key}.name`, values),
    prompt: t(`moment.${moment.key}.prompt`, values),
    shortDate: new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' }).format(at),
    dateLabel: new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(at),
  }
}
