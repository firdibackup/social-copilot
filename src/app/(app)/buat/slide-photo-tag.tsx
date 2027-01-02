import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MediaImage } from '@/components/media-image'
import { PhotoEditNote } from './photo-edit'
import { SheetDialog } from './sheet-dialog'
import { Thumbnail } from './thumbnail'

/** 36 px high beside a mouse, 44 on a phone; a long name ends in dots. */
export const TAG = 'inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:h-9 md:max-w-[22rem]'

const HOVER_MS = 300
/** Long enough to move the cursor from the tag onto the preview. */
const LEAVE_MS = 160
const WIDTH = 316
const GAP = 8
const EDGE = 12

export function TagImage({ id, src, large = false }: { id: string; src: string | null; large?: boolean }) {
  const size = large ? 'relative max-h-[46dvh] min-h-56 w-full rounded-xl object-contain md:max-h-64' : 'size-[34px] shrink-0 rounded-full object-cover md:size-7'
  if (id === 'attachment') return src ? <MediaImage src={src} alt="" className={size} /> : null
  if (!large) return <Thumbnail id={id} src={src ?? ''} size={96} className={size} />
  // The tag's small picture is there already: it stands in until the large one is.
  return (
    <span className="relative block overflow-hidden rounded-xl bg-zinc-50">
      <Thumbnail id={id} src={src ?? ''} size={96} eager className="absolute inset-0 size-full object-contain blur-[2px]" />
      <Thumbnail id={id} src={src ?? ''} size={640} eager className={size} />
    </span>
  )
}

interface PhotoTagProps {
  /** Product, place, …: said in the preview and to a screen reader, not on the tag. */
  kind: string | null
  name: string
  /** More photos stand beside this one: only its picture on a phone, and a short name on a laptop. */
  several: boolean
  image: ReactNode
  large: ReactNode
  number: number
  /** The owner's choice, or a picture they attached: never an automatic one. */
  own: boolean
  reason: string
  warning: { short: string; text: string } | null
  readOnly: boolean
  releaseLabel: string
  releaseNote: string | null
  /** What the AI will change in it. */
  change: string | null
  /** "Ubah dengan AI", with the change it has now; null where the photo is placed as it is. */
  edit: { note: string | null; onEdit: () => void; onOriginal: () => void } | null
  /** What else can be done with this picture. */
  more?: ReactNode
  onLook?: () => void
  onChange: () => void
  onRelease: () => void
}

/**
 * A photo on a slide, by name. Pointing at it or tabbing to it shows the picture beside it; a click or Enter keeps that
 * open and moves into it; on a phone a tap opens it from the bottom. Esc closes it and goes back to the tag.
 */
export function PhotoTag({ kind, name, several, image, large, number, own, reason, warning, readOnly, releaseLabel, releaseNote, change, edit, more, onLook, onChange, onRelease }: PhotoTagProps) {
  const t = useTranslations('editor.slidePhotos')
  const [open, setOpen] = useState<'peek' | 'kept' | 'sheet' | null>(null)
  const tag = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Focus coming back after Esc says nothing about wanting to see it again. */
  const quiet = useRef(false)

  useEffect(() => () => clearTimeout(timer.current), [])
  const later = (ms: number, next: () => void) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(next, ms)
  }
  const enter = (type: string) => {
    if (type !== 'mouse') return
    if (open) clearTimeout(timer.current)
    else later(HOVER_MS, () => setOpen((now) => now ?? 'peek'))
  }
  const leave = (type: string) => {
    if (type === 'mouse') later(LEAVE_MS, () => setOpen((now) => (now === 'peek' ? null : now)))
  }
  const close = (back: boolean) => {
    clearTimeout(timer.current)
    setOpen(null)
    if (!back) return
    quiet.current = true
    tag.current?.focus({ preventScroll: true })
    quiet.current = false
  }

  const floating = open === 'peek' || open === 'kept'
  useLayoutEffect(() => {
    const box = card.current
    if (!floating || !box) return
    if (!box.matches(':popover-open')) box.showPopover?.()
    const place = () => {
      const at = tag.current?.getBoundingClientRect()
      if (!at) return
      const below = innerHeight - at.bottom
      const height = box.offsetHeight
      const top = below >= height + GAP + EDGE || below >= at.top ? at.bottom + GAP : at.top - GAP - height
      box.style.top = `${Math.max(EDGE, Math.min(top, innerHeight - height - EDGE))}px`
      box.style.left = `${Math.max(EDGE, Math.min(at.left, innerWidth - WIDTH - EDGE))}px`
    }
    place()
    const grown = new ResizeObserver(place)
    grown.observe(box)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      grown.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [floating])
  useEffect(() => {
    if (!floating) return
    const outside = (event: PointerEvent) => {
      const to = event.target as Node
      if (!tag.current?.contains(to) && !card.current?.contains(to)) setOpen(null)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [floating])

  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !floating) return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }
  const label = [t(own ? 'labelMine' : 'labelAuto', { number, name: kind ? `${name} (${kind})` : name }), ...(change ? [t('edit.pending', { change })] : [])].join(', ')

  const content = (
    <>
      {large}
      <p className="mt-3 text-sm font-semibold break-words text-ink">{name}</p>
      <p className="mt-0.5 text-xs text-ink-muted">{kind ? `${kind}. ${reason}` : reason}</p>
      {warning && <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900">{warning.text}</p>}
      {!readOnly && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" tabIndex={open === 'peek' ? -1 : undefined} onClick={() => { close(false); onChange() }}
              className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-9">
              {t('change')}
            </button>
            <button type="button" tabIndex={open === 'peek' ? -1 : undefined} onClick={() => { close(false); onRelease() }}
              className="inline-flex min-h-11 items-center rounded-full border border-hairline bg-white px-4 text-sm font-medium text-ink transition-colors hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-9">
              {releaseLabel}
            </button>
          </div>
          {releaseNote && <p className="mt-2 text-xs text-ink-muted">{releaseNote}</p>}
          {edit && <PhotoEditNote note={edit.note} onEdit={() => { close(false); edit.onEdit() }} onOriginal={() => { close(false); edit.onOriginal() }} />}
          {more}
        </>
      )}
    </>
  )

  return (
    <>
      <button
        ref={tag}
        type="button"
        aria-label={warning ? `${label}, ${warning.short}` : label}
        aria-haspopup="dialog"
        aria-expanded={open !== null}
        onPointerEnter={(event) => enter(event.pointerType)}
        onPointerLeave={(event) => leave(event.pointerType)}
        onFocus={(event) => { if (!quiet.current && event.currentTarget.matches(':focus-visible') && !matchMedia('(max-width: 767px)').matches) setOpen((now) => now ?? 'peek') }}
        onBlur={(event) => { if (!card.current?.contains(event.relatedTarget)) setOpen((now) => (now === 'sheet' ? now : null)) }}
        onKeyDown={keys}
        onClick={(event) => {
          onLook?.()
          clearTimeout(timer.current)
          if (matchMedia('(max-width: 767px), (hover: none)').matches) return setOpen('sheet')
          if (open === 'kept') return setOpen(null)
          setOpen('kept')
          // From the keyboard: on into the preview.
          if (event.detail === 0) requestAnimationFrame(() => card.current?.querySelector('button')?.focus())
        }}
        title={several ? name : undefined}
        className={`${TAG} text-left ${several ? 'w-11 shrink-0 justify-center px-0 md:w-auto md:max-w-[120px] md:pr-2.5 md:pl-1' : 'pl-1.5 md:max-w-[22rem]'} ${warning ? 'border-hairline bg-zinc-100 text-ink-muted' : own ? 'border-accent/30 bg-accent-soft text-accent-deep' : 'border-hairline bg-white text-ink hover:border-zinc-400'}`}
      >
        {image}
        <span className={`min-w-0 truncate font-semibold ${several ? 'hidden md:inline' : ''}`}>{name}</span>
        {change && !several && !warning && <span className="min-w-0 shrink-0 truncate max-w-[45%]">· {change}</span>}
        {several ? null : warning ? <span className="shrink-0 text-ink-muted">{warning.short}</span> : !own && <span className="hidden shrink-0 text-ink-muted md:inline">{t('auto')}</span>}
      </button>
      {floating && (
        <div
          ref={card}
          popover="manual"
          role="dialog"
          aria-label={label}
          onPointerEnter={(event) => enter(event.pointerType)}
          onPointerLeave={(event) => leave(event.pointerType)}
          onKeyDown={keys}
          onPointerDown={() => setOpen((now) => (now === 'peek' ? 'kept' : now))}
          onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== tag.current) setOpen(null) }}
          style={{ width: WIDTH }}
          className="fixed m-0 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-2xl border border-hairline bg-white p-3 text-left shadow-[0_12px_32px_rgba(20,21,31,0.16)]"
        >
          {content}
        </div>
      )}
      <SheetDialog open={open === 'sheet'} wide={false} title={t('sheetTitle', { number })} closeLabel={t('close')} onClose={() => setOpen(null)}>{content}</SheetDialog>
    </>
  )
}
