'use client'

import { CircleAlert, Coins } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { showUpgradeDialog, UPGRADE_HREF } from '@/components/upgrade-dialog'
import { formatShortDateTime } from '@/lib/format'
import { videoApi } from '@/lib/video/client'
import { VIDEO_SIZES } from '@/lib/video/doc'
import type { ExportTerms } from '@/lib/video/options'
import { clock, cx, Note, SECONDARY, Slider } from './controls'
import { useEditor } from './editor-context'

/** What Ekspor and Jadwalkan share: the cover, what making the file costs, and why it can't be made. */

/** Reels takes nothing shorter; the server checks the same. */
const MIN_MS = 3000
const FRAME_MS = 1000 / 30

/** What an export is now, read while one may be asked for. Without an answer the button stays on; the server checks anyway. */
export function useExportTerms(wanted: boolean): ExportTerms | null {
  const { project } = useEditor()
  const [terms, setTerms] = useState<ExportTerms | null>(null)
  useEffect(() => {
    if (!wanted) return
    let current = true
    videoApi<ExportTerms>(`projects/${project.id}/render`).then((now) => { if (current) setTerms(now) }, () => {})
    return () => { current = false }
  }, [wanted, project.id])
  return terms
}

export type ExportBlock = 'short' | 'spent' | 'lacking' | 'tooLong' | null

/** Why the file can't be made now, if so. */
export function useExportBlock(terms: ExportTerms | null): ExportBlock {
  const { total, render: { error } } = useEditor()
  if (total < MIN_MS) return 'short'
  if (error === 'daily_limit' || terms?.full) return 'spent'
  if (terms && terms.cost > terms.left) return 'lacking'
  return terms?.trial && terms.charge !== 'reel' && total > terms.trial.maxSeconds * 1000 ? 'tooLong' : null
}

export function BlockNote({ block, terms }: { block: ExportBlock; terms: ExportTerms | null }) {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.finish')
  const router = useRouter()
  const seePlans = <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => void showUpgradeDialog(router.push)}>{t('media.seePlans')}</button>
  if (block === 'short') return <Note tone="warn" icon={CircleAlert} title={h('tooShort')} />
  if (block === 'spent') return <Note tone="warn" icon={CircleAlert} title={h('limitTitle')} text={h('limitText', { count: terms?.perDay ?? 0 })} />
  if (block === 'lacking' && terms) {
    return (
      <Note tone="warn" icon={Coins} title={terms.trial ? t('media.trialUsed') : t('media.short', { short: terms.cost - terms.left })} text={terms.trial ? terms.trial.deleteAt ? h('trialRepeatsUsed', { count: terms.trial.repeats }) : h('trialUsed', { count: terms.trial.videos }) : h('shortHint', { cost: terms.cost, left: terms.left })}>
        {terms.trial ? seePlans : <Link href={UPGRADE_HREF} className={cx(SECONDARY, 'h-9')}>{t('media.addCredits')}</Link>}
      </Note>
    )
  }
  return block === 'tooLong' && terms?.trial ? <Note tone="warn" icon={CircleAlert} title={h('trialLength', { seconds: terms.trial.maxSeconds })} text={h('trialLengthHint')}>{seePlans}</Note> : null
}

export function ExportPrice({ terms: { charge, cost, left, until, trial } }: { terms: ExportTerms }) {
  const { locale } = useEditor()
  const t = useTranslations('video.halaman.finish')
  const text = charge === 'reel' ? t('priceReel')
    : charge === 'repeat' ? t(trial ? 'priceRepeatTrial' : 'priceRepeat', { until: until ? formatShortDateTime(new Date(until), locale) : '', count: trial?.repeats ?? 0 })
      : trial ? t('priceTrial', { count: trial.videos, seconds: trial.maxSeconds, repeats: trial.repeats, days: trial.days }) : t('pricePaid', { cost, left })
  return <p className="flex gap-2 text-xs text-ink-muted"><Coins size={14} className="mt-px shrink-0" aria-hidden="true" /><span>{text}</span></p>
}

/** The picture of the video that stands for it, chosen by its moment. */
export function useCoverAt() {
  const { total, finishAt } = useEditor()
  const last = Math.max(0, total - FRAME_MS)
  const [coverAtMs, setCoverAtMs] = useState(Math.min(finishAt ?? 0, last))
  return { coverAtMs, setCoverAtMs, last }
}

export function CoverSlider({ at: { coverAtMs, setCoverAtMs, last } }: { at: ReturnType<typeof useCoverAt> }) {
  const { seek } = useEditor()
  const h = useTranslations('video.halaman.finish')
  return (
    <>
      <Slider label={h('cover')} min={0} max={Math.floor(last)} step={100} value={Math.round(coverAtMs)} show={clock(coverAtMs, true)} onChange={(ms) => { setCoverAtMs(ms); seek(ms) }} />
      <p className="mt-1 text-xs text-ink-muted">{h('coverHint')}</p>
    </>
  )
}

export function MadeCover({ url }: { url: string }) {
  const t = useTranslations('video.halaman.finish')
  // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour
  return <img src={url} alt={t('cover')} className="aspect-[9/16] w-full rounded-lg bg-black object-cover" />
}

/** A live copy of the preview behind the dialog, so the cover is seen while it is chosen. */
export function CoverFrame() {
  const { doc } = useEditor()
  const t = useTranslations('video.halaman.finish')
  const ref = useRef<HTMLCanvasElement>(null)
  const { width, height } = VIDEO_SIZES[doc.ratio]
  useEffect(() => {
    const copy = ref.current
    const ctx = copy?.getContext('2d')
    if (!copy || !ctx) return
    let next = 0
    const draw = () => {
      const preview = document.querySelector<HTMLCanvasElement>('canvas[role="img"]')
      if (preview?.width) ctx.drawImage(preview, 0, 0, copy.width, copy.height)
      next = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(next)
  }, [width, height])
  return <canvas ref={ref} width={400} height={Math.round((400 * height) / width)} aria-label={t('cover')} role="figure" className="block w-full rounded-lg bg-black" />
}
