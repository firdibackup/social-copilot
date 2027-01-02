import { Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import { UploadButton } from '@/components/upload-button'
import type { Asset } from '@/lib/assets'
import { rankPhotos } from '@/lib/slide-photos'
import { SheetDialog } from './sheet-dialog'
import { findPhotos, photoKind, photoName } from './slide-photo-options'
import { Thumbnail } from './thumbnail'
import type { SlidePhotos } from './use-slide-photos'

const KINDS = ['product', 'people', 'place', 'logo', 'other'] as const
/** One row of the grid on a laptop. */
const BEST = 5

interface SlidePhotoPickerProps {
  picker: SlidePhotos['picker']
  library: Asset[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onUploaded: (assets: Asset[]) => void
}

/** One photo for one slide: what fits it best first, then everything in Aset, or a new one. A tap picks it. */
export function SlidePhotoPicker(props: SlidePhotoPickerProps) {
  const t = useTranslations('editor.slidePhotos')
  const { picking, close } = props.picker
  return (
    <SheetDialog open={picking !== null} wide title={t('picker.title', { number: (picking?.index ?? 0) + 1 })} closeLabel={t('close')} onClose={close}>
      <Choices key={`${picking?.index}:${picking?.replace}`} {...props} />
    </SheetDialog>
  )
}

function Choices({ picker, library, loading, error, onRetry, onUploaded }: SlidePhotoPickerProps) {
  const t = useTranslations('editor.slidePhotos')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<string | null>(null)
  const { slide, groups, choose } = picker
  const shown = new Set(slide?.photos?.list.map((photo) => photo.id))
  // The slide's own photo stays in the list, marked, in front.
  const all = [...library].sort((a, b) => Number(shown.has(b.id)) - Number(shown.has(a.id)))
  const found = findPhotos(all, query, kind)
  const searching = query.trim() !== '' || kind !== null
  const byId = new Map(library.map((asset) => [asset.id, asset]))
  const inUse = searching ? [] : all.filter((asset) => shown.has(asset.id))
  const best = slide && !searching
    ? [...inUse, ...rankPhotos(slide, groups).flatMap((photo) => (photo.fit > 0 && !shown.has(photo.id) ? byId.get(photo.id) ?? [] : []))].slice(0, Math.max(BEST, inUse.length)) : []
  const rest = found.filter((asset) => !best.includes(asset))
  const own = library.some((asset) => asset.origin !== 'ai')
  const kinds = KINDS.filter((value) => library.some((asset) => photoKind(asset) === value))
  // Finished slides stand apart, at the end: they are not photos of the owner.
  const made = library.some((asset) => asset.origin === 'ai')
  const chips = [null, ...(kinds.length > 1 ? kinds : []), ...(made ? ['ai' as const] : [])]
  const upload = <UploadButton onUploaded={(assets) => { onUploaded(assets); if (assets[0]) choose(assets[0].id) }} />

  const grid = (assets: Asset[]): ReactNode => (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {assets.map((asset) => {
        const name = photoName(asset, groups) ?? (asset.origin === 'ai' ? t('kinds.ai') : t('photo'))
        const here = shown.has(asset.id)
        const elsewhere = here ? null : picker.usedOn(asset.id)
        const mark = here ? t('picker.inUse') : elsewhere && t('picker.usedOn', { number: elsewhere })
        return (
          <li key={asset.id} className="min-w-0">
            <button type="button" onClick={() => (here ? picker.close() : choose(asset.id))} title={name} aria-pressed={here}
              className="group relative block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Thumbnail id={asset.id} src={asset.url} size={256} className={`aspect-square w-full rounded-xl border object-cover transition-colors group-hover:border-accent ${here ? 'border-accent ring-2 ring-accent' : 'border-hairline'}`} />
              {mark && <span className={`absolute top-1.5 left-1.5 rounded-full px-2 py-0.5 text-[11px] leading-4 font-semibold ${here ? 'bg-accent text-white' : 'bg-white/95 text-ink'}`}>{mark}</span>}
              <span className="mt-1 block truncate text-xs text-ink">{name}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(own || kind === 'ai') && (
          <label className="flex min-h-11 min-w-0 flex-1 basis-56 items-center gap-2 rounded-full border border-hairline px-3.5 focus-within:border-accent">
            <Search size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('picker.search')} aria-label={t('picker.search')}
              className="min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-ink-soft focus:outline-none md:text-sm" />
          </label>
        )}
        {own && upload}
      </div>
      {chips.length > 1 && (
        <div role="group" aria-label={t('picker.kind')} className="flex flex-wrap gap-1.5">
          {chips.map((value) => (
            <button key={value ?? 'all'} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}
              className={`min-h-11 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent md:min-h-9 ${kind === value ? 'border-accent bg-accent-soft text-accent' : 'border-hairline text-ink-muted hover:border-zinc-400'}`}>
              {t(`kinds.${value ?? 'all'}`)}
            </button>
          ))}
        </div>
      )}
      {loading && library.length === 0 && <p role="status" className="text-sm text-ink-muted">{t('loading')}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error} <button type="button" onClick={onRetry} className="underline">{t('picker.retry')}</button></p>}
      {!own && kind === null && !loading && !error && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-ink-muted">{t('picker.empty')}</p>
          {upload}
        </div>
      )}
      {best.length > 0 && <section><h3 className="mb-2 text-xs font-semibold text-ink-muted">{t('picker.best')}</h3>{grid(best)}</section>}
      {rest.length > 0 && <section>{best.length > 0 && <h3 className="mb-2 text-xs font-semibold text-ink-muted">{t('picker.more')}</h3>}{grid(rest)}</section>}
      {searching && (own || kind === 'ai') && found.length === 0 && <p role="status" className="text-sm text-ink-muted">{t('picker.none')}</p>}
    </div>
  )
}
