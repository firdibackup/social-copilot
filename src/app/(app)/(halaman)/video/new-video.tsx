'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { VIDEO_SIZES, type VideoRatio } from '@/lib/video/doc'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const RATIOS = Object.keys(VIDEO_SIZES) as VideoRatio[]

/** The shape of an empty video; it can still be changed in the editor. */
export function NewVideo({ busy, failure, onStart, onClose }: { busy: boolean; failure: string | null; onStart: (ratio: VideoRatio) => void; onClose: () => void }) {
  const t = useTranslations('video')
  const ref = useRef<HTMLDialogElement>(null)
  const [ratio, setRatio] = useState<VideoRatio>('9:16')
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-labelledby="new-video" onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault() }} onClick={(event) => { if (event.target === event.currentTarget && !busy) event.currentTarget.close() }}
      className="m-auto w-[min(30rem,calc(100vw-1.5rem))] rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-[rgb(20_21_31/0.36)] backdrop:backdrop-blur-[3px]">
      <form onSubmit={(event) => { event.preventDefault(); onStart(ratio) }} className="space-y-4 p-5">
        <div>
          <h2 id="new-video" className="text-lg font-semibold">{t('list.new')}</h2>
          <p className="mt-1 text-sm text-ink-muted">{t('halaman.list.shapeHint')}</p>
        </div>
        <fieldset disabled={busy} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <legend className="sr-only">{t('list.shape')}</legend>
          {RATIOS.map((value) => {
            const { width, height } = VIDEO_SIZES[value]
            return (
              <label key={value} className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-hairline px-2 py-3 text-center hover:border-accent/50 has-checked:border-accent has-checked:bg-accent-soft/45 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
                <input type="radio" name="ratio" checked={ratio === value} onChange={() => setRatio(value)} className="sr-only" />
                <span aria-hidden="true" className="flex h-14 items-center"><span className="block rounded border-2 border-current text-accent" style={{ aspectRatio: `${width} / ${height}`, height: height > width ? 56 : height === width ? 44 : 32 }} /></span>
                <span><span className="block text-sm font-semibold">{value}</span><span className="block text-xs text-ink-muted">{t(`halaman.list.shapes.${value.replace(':', 'x') as '9x16'}`)}</span></span>
              </label>
            )
          })}
        </fieldset>
        {failure && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => ref.current?.close()} className={`h-11 rounded-lg border border-hairline bg-white px-4 text-sm font-semibold hover:bg-zinc-50 disabled:text-zinc-500 ${FOCUS}`}>{t('list.cancel')}</button>
          <button disabled={busy} className={`h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-zinc-500 ${FOCUS}`}>{busy ? t('list.creating') : t('halaman.list.start')}</button>
        </div>
      </form>
    </dialog>
  )
}
