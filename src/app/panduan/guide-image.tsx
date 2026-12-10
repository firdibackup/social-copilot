'use client'

import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRef } from 'react'

/** A step's marked screenshot in a browser frame; tapping it opens it full size (a phone can't read it at 390 px). */
export function GuideImage({ src, width, height, alt, url }: { src: string; width: number; height: number; alt: string; url: string }) {
  const t = useTranslations('guide.article')
  const zoom = useRef<HTMLDialogElement>(null)
  return (
    <figure className="mt-5 overflow-hidden rounded-2xl border border-hairline bg-white shadow-[0_18px_40px_-28px_rgb(43_33_160/0.45)]">
      <div aria-hidden="true" className="flex items-center gap-2 border-b border-hairline bg-zinc-50 px-3 py-2">
        <span className="flex gap-1"><span className="size-2.5 rounded-full bg-zinc-300" /><span className="size-2.5 rounded-full bg-zinc-300" /><span className="size-2.5 rounded-full bg-zinc-300" /></span>
        <span className="ml-2 truncate rounded-md bg-white px-2 py-0.5 text-[11px] text-ink-soft">{url}</span>
      </div>
      <button type="button" aria-label={t('zoom', { alt })} onClick={() => zoom.current?.showModal()} className="block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
        {/* eslint-disable-next-line @next/next/no-img-element -- static, already sized webp in /public */}
        <img src={src} width={width} height={height} alt={alt} loading="lazy" decoding="async" className="block h-auto w-full" />
      </button>
      <dialog ref={zoom} aria-label={alt} onClick={() => zoom.current?.close()}
        className="m-auto max-h-none max-w-none bg-transparent p-3 backdrop:bg-[rgba(20,21,31,0.82)]">
        <button type="button" aria-label={t('closeZoom')} onClick={() => zoom.current?.close()}
          className="fixed top-3 right-3 inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow">
          <X size={20} aria-hidden="true" />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} width={width} height={height} alt="" className="max-h-[92dvh] w-auto max-w-[96vw] rounded-xl" />
      </dialog>
    </figure>
  )
}
