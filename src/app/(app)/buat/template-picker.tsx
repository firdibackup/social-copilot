'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronLeft, LayoutTemplate, LoaderCircle, Plus, Sparkles, X } from 'lucide-react'
import { TEMPLATE_SETS, type TemplateSet } from '@/content/templates'
import { renderDesignCanvas } from '@/lib/design-browser'
import type { DesignDoc } from '@/lib/design-doc'
import { familyOf } from './layer-editor-canvas'
import type { ScriptSlide } from '@/lib/script-options'
import { fillTemplateAction, templateSlidesAction } from './template-actions'
import { previewImageUrl, setPreview, templateSlides } from './template-slides'

const family = familyOf as (name: string) => string

/** One page drawn with the slide renderer, as the slide will look. Pulses while loading; says so when it fails. */
export function TemplateThumb({ doc, index, width }: { doc: DesignDoc; index: number; width: number }) {
  const t = useTranslations('editor.designEditor')
  const ref = useRef<HTMLCanvasElement>(null)
  const page = doc.pages[index]
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    void renderDesignCanvas(doc, index, family, width / page.width, previewImageUrl).then(image => {
      const target = ref.current
      if (!live || !target) return
      target.width = image.width
      target.height = image.height
      target.getContext('2d')?.drawImage(image, 0, 0)
      setState('ready')
    }).catch(() => { if (live) setState('failed') })
    return () => { live = false }
  }, [doc, index, page.width, width, attempt])
  return <span className="relative block">
    <canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${page.width} / ${page.height}` }}
      className={`block w-full rounded-lg bg-zinc-100 ring-1 ring-hairline ${state === 'loading' ? 'animate-pulse' : ''}`} />
    {state === 'failed' && <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-zinc-100 p-2 text-center text-[11px] text-ink-muted">
      {t('previewFailed')}
      <span role="button" tabIndex={0} onClick={event => { event.stopPropagation(); setState('loading'); setAttempt(value => value + 1) }}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setState('loading'); setAttempt(value => value + 1) } }}
        className="font-semibold text-accent underline">{t('retry')}</span>
    </span>}
  </span>
}

/**
 * The template sets as cards; a set opens to its pages. Picking a page uses that page, "Pakai semua" every page.
 * `many` false offers single pages only (replacing one slide). `room` caps how many pages may be added at once.
 */
export function TemplateSets({ disabled, many, room, onUse, wide = false }: {
  disabled: boolean
  many: boolean
  room: number
  onUse: (set: TemplateSet, pages: number[]) => void
  /** More cards per row, for a dialog rather than the editor's side panel. */
  wide?: boolean
}) {
  const grid = wide ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5' : 'grid-cols-2'
  const t = useTranslations('editor.templates')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const [open, setOpen] = useState<TemplateSet | null>(null)
  if (open) {
    const preview = setPreview(open)
    const all = open.doc.pages.map((_, index) => index)
    return <div className="min-w-0 space-y-3">
      <button type="button" onClick={() => setOpen(null)} className="-ml-1 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-ink hover:bg-zinc-100">
        <ChevronLeft size={16} aria-hidden="true" />{open.name[locale]}
      </button>
      <p className="text-xs leading-relaxed text-ink-muted">{open.description[locale]}</p>
      {many && <button type="button" disabled={disabled || all.length > room} onClick={() => onUse(open, all)}
        className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-ink-soft">
        <Plus size={16} aria-hidden="true" />{t('useAll', { count: all.length })}
      </button>}
      {many && all.length > room && <p className="text-[11px] text-ink-muted">{t('noRoom', { count: room })}</p>}
      <div className={`grid gap-3 ${grid}`}>
        {all.map(index => <button key={index} type="button" disabled={disabled || room < 1} onClick={() => onUse(open, [index])}
          className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
          <span className="block rounded-lg transition-shadow group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]">
            <TemplateThumb doc={preview} index={index} width={200} />
          </span>
          <span className="mt-1 block truncate text-xs text-ink-muted">{t('page', { number: index + 1, name: open.doc.pages[index].name })}</span>
        </button>)}
      </div>
    </div>
  }
  return <div className={`grid min-w-0 gap-3 ${grid}`}>
    {TEMPLATE_SETS.map(set => <button key={set.slug} type="button" disabled={disabled} onClick={() => setOpen(set)}
      className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
      <span className="block rounded-lg transition-shadow group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]">
        <TemplateThumb doc={setPreview(set)} index={0} width={200} />
      </span>
      <span className="mt-1 block truncate text-xs font-medium text-ink">{set.name[locale]}</span>
      <span className="block text-[11px] text-ink-muted">{t('slides', { count: set.doc.pages.length })}</span>
    </button>)}
  </div>
}

/**
 * "Mulai dari template" on a new post: the picked pages become a draft at once (with their sample photos), which
 * `onCreated` opens. `onError` shows a failure the caller words (a full storage, say) instead of the dialog.
 */
export function TemplateStart({ onCreated, onError }: { onCreated: (postId: string, assetIds: string[]) => void; onError: (text: string) => boolean }) {
  const t = useTranslations('editor.templates')
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function use(set: TemplateSet, pages: number[]) {
    setBusy(true)
    setError(null)
    try {
      const made = await templateSlides(set, pages)
      if ('error' in made) { if (!onError(made.error)) setError(made.error); return }
      const form = new FormData()
      for (const item of made.slides) {
        form.append('full', item.full.blob, 'slide.jpg')
        form.append('background', item.background.blob, 'latar.jpg')
        form.append('doc', JSON.stringify(item.doc))
      }
      const result = await templateSlidesAction(form)
      if ('error' in result) { if (!onError(result.error)) setError(result.error); return }
      dialog.current?.close()
      onCreated(result.postId, result.assetIds)
    } catch {
      setError(t('failed'))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button type="button" onClick={() => { setError(null); dialog.current?.showModal() }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-zinc-50">
      <LayoutTemplate size={15} aria-hidden="true" />{t('start')}
    </button>
    <dialog ref={dialog} aria-labelledby="template-start-heading" onCancel={event => { if (busy) event.preventDefault() }}
      className="m-auto w-[min(60rem,calc(100%-2rem))] rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="template-start-heading" className="text-lg font-semibold text-ink">{t('pickerTitle')}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t('pickerHint')}</p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} disabled={busy} aria-label={t('close')}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><LoaderCircle size={15} aria-hidden="true" className="animate-spin" />{t('busy')}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="max-h-[65vh] overflow-y-auto pr-1">
          <TemplateSets wide disabled={busy} many room={10} onUse={(set, pages) => void use(set, pages)} />
        </div>
      </div>
    </dialog>
  </>
}

/**
 * "Isi template dari skrip": the owner picks a set and the AI writes its text boxes and caption from the idea's script
 * (cover, inner pages in turn, closing); the pages then become a draft that opens in Edit desain, photo slots empty.
 */
export function TemplateFill({ ideaId, script, cost, short, onCreated, onError }: {
  ideaId: string
  script: ScriptSlide[]
  /** The credits one fill takes, as the composer words prices. */
  cost: string
  /** Not enough credits: the button says so instead of opening. */
  short: string | null
  onCreated: (postId: string, assetIds: string[]) => void
  onError: (text: string) => boolean
}) {
  const t = useTranslations('editor.templates')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  async function fill(set: TemplateSet) {
    setBusy(set.slug)
    setError(null)
    try {
      const filled = await fillTemplateAction({ ideaId, slug: set.slug, script })
      if ('error' in filled) { if (!onError(filled.error)) setError(filled.error); return }
      // A set of its own: no demo photos, and not the gallery's cached preview of the original.
      const made = await templateSlides({ ...set, slug: `${set.slug}:isi`, photos: {}, doc: filled.doc }, filled.doc.pages.map((_, index) => index))
      if ('error' in made) { if (!onError(made.error)) setError(made.error); return }
      const form = new FormData()
      for (const item of made.slides) {
        form.append('full', item.full.blob, 'slide.jpg')
        form.append('background', item.background.blob, 'latar.jpg')
        form.append('doc', JSON.stringify(item.doc))
      }
      if (filled.caption) form.set('caption', filled.caption)
      const result = await templateSlidesAction(form)
      if ('error' in result) { if (!onError(result.error)) setError(result.error); return }
      dialog.current?.close()
      onCreated(result.postId, result.assetIds)
    } catch {
      setError(t('failed'))
    } finally {
      setBusy(null)
    }
  }
  return <>
    <button type="button" disabled={short !== null} title={short ?? t('fillCost', { cost })}
      onClick={() => { setError(null); dialog.current?.showModal() }}
      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-ink-soft">
      <Sparkles size={15} aria-hidden="true" />{t('fill')}
    </button>
    <dialog ref={dialog} aria-labelledby="template-fill-heading" onCancel={event => { if (busy) event.preventDefault() }}
      className="m-auto w-[min(60rem,calc(100%-2rem))] rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="template-fill-heading" className="text-lg font-semibold text-ink">{t('fillTitle')}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t('fillHint', { count: script.length, cost })}</p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} disabled={busy !== null} aria-label={t('close')}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><LoaderCircle size={15} aria-hidden="true" className="animate-spin" />{t('fillBusy')}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="grid max-h-[65vh] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-4 lg:grid-cols-5">
          {TEMPLATE_SETS.map(set => <button key={set.slug} type="button" disabled={busy !== null} onClick={() => void fill(set)}
            className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
            <span className="relative block rounded-lg transition-shadow group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]">
              <TemplateThumb doc={setPreview(set)} index={0} width={200} />
              {busy === set.slug && <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-white/60">
                <LoaderCircle size={22} aria-hidden="true" className="animate-spin text-accent" />
              </span>}
            </span>
            <span className="mt-1 block truncate text-xs font-medium text-ink">{set.name[locale]}</span>
            <span className="block truncate text-[11px] text-ink-muted">{set.description[locale]}</span>
          </button>)}
        </div>
      </div>
    </dialog>
  </>
}
