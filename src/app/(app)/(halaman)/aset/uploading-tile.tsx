'use client'

import { Check, Film, Image as ImageIcon, LoaderCircle, Music, TriangleAlert, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCallback } from 'react'
import { UploadPreview } from '@/components/upload-preview'
import type { AssetKind } from '@/lib/video/options'

const ICONS = { video: Film, audio: Music, image: ImageIcon }

interface UploadingTileProps {
  file: File
  kind: AssetKind
  /** What it is doing now. */
  label: string
  /** 0 to 1, where that is known. */
  share?: number
  done?: boolean
  error: string | null
  dismiss: () => void
  /** The first one is brought on screen: on a phone the grid starts below the product list. */
  first: boolean
}

/** A file on its way, standing in the grid where it will be. */
export function UploadingTile({ file, kind, label, share, done, error, dismiss, first }: UploadingTileProps) {
  const t = useTranslations('assets.media')
  const Icon = ICONS[kind]
  // Only when it appears: the next one in line must not pull the page back.
  const show = useCallback((node: HTMLLIElement | null) => { if (node?.dataset.first === 'true') node.scrollIntoView({ block: 'nearest' }) }, [])
  if (error) {
    return (
      <li ref={show} data-first={first} className="col-span-full flex scroll-my-24 items-start gap-3 rounded-lg border border-red-200 bg-red-50 py-2 pl-3 text-sm text-red-800">
        <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <div role="alert" className="min-w-0 flex-1">
          <p className="truncate font-medium">{file.name}</p>
          <p className="mt-0.5 text-xs leading-relaxed">{error}</p>
        </div>
        <button type="button" aria-label={t('dismiss', { name: file.name })} onClick={dismiss} className="mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg hover:bg-red-100 pointer-coarse:size-11"><X size={16} aria-hidden="true" /></button>
      </li>
    )
  }
  const percent = share === undefined ? undefined : Math.round(share * 100)
  return (
    <li ref={show} data-first={first} className="min-w-0 scroll-my-24">
      <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-zinc-100 text-ink-muted">
        <Icon size={32} aria-hidden="true" />
        <UploadPreview file={file} kind={kind} />
        <div className="absolute inset-x-2 bottom-2 rounded-md bg-zinc-950/75 px-2 py-1.5 text-white">
          <p className="flex items-center gap-1.5 text-xs font-medium tabular-nums">
            {done ? <Check size={14} className="shrink-0" aria-hidden="true" /> : <LoaderCircle size={14} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            <span className="truncate">{label}</span>
          </p>
          {percent !== undefined && <span role="progressbar" aria-label={file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/30"><span className="block h-full bg-white transition-[width]" style={{ width: `${percent}%` }} /></span>}
        </div>
      </div>
      <p title={file.name} className="mt-1.5 truncate text-xs font-medium text-ink">{file.name}</p>
    </li>
  )
}
