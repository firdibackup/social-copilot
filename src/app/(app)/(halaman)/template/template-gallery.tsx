'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { fontFamilyOf } from '@/components/font-previews'
import { TEMPLATE_SETS, type TemplateSet } from '@/content/templates'
import { renderDesignCanvas } from '@/lib/design-browser'
import type { DesignDoc } from '@/lib/design-doc'
import { copyTemplateSetAction } from '@/app/(app)/buat/canvas-template-actions'
import { previewImageUrl, setPreview, uploadSetPhotos } from '@/app/(app)/buat/design-editor/template-photos'

const familyOf = (name: string) => fontFamilyOf(name) ?? 'sans-serif'
/**
 * One page drawn with the editor's own renderer, so the gallery shows exactly what opens. It pulses while the photos
 * and fonts load and says so when drawing fails; `retry` adds a button for that (not inside a card, which is a button).
 */
function SetPage({ doc, index, width, className = '', retry = false }: { doc: DesignDoc; index: number; width: number; className?: string; retry?: boolean }) {
  const t = useTranslations('editor.designEditor')
  const ref = useRef<HTMLCanvasElement>(null)
  const page = doc.pages[index]
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    void renderDesignCanvas(doc, index, familyOf, width / page.width, previewImageUrl).then(image => {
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
    <canvas ref={ref} aria-hidden="true" className={`block w-full rounded-xl bg-zinc-100 ${state === 'loading' ? 'animate-pulse' : ''} ${className}`}
      style={{ aspectRatio: `${page.width} / ${page.height}` }} />
    {state === 'failed' && <span role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-zinc-100 p-3 text-center text-xs text-ink-muted">
      {t('previewFailed')}
      {retry && <button type="button" onClick={() => { setState('loading'); setAttempt(value => value + 1) }}
        className="rounded-lg border border-hairline bg-white px-3 py-1 font-medium text-ink hover:border-accent">{t('retry')}</button>}
    </span>}
  </span>
}

/** Built-in multi-page sets; a card opens every page, and "Pakai template" saves a copy and opens it in the editor. */
export function TemplateGallery() {
  const t = useTranslations('editor.designEditor')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState<TemplateSet | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function show(set: TemplateSet) {
    setOpen(set)
    setError(null)
    dialog.current?.showModal()
  }

  function use(set: TemplateSet) {
    startTransition(async () => {
      const result = await (async () => {
        const uploaded = await uploadSetPhotos(set)
        if ('error' in uploaded) return uploaded
        // The first page as "Template saya" shows it; the demo photos look the same as the owner's copies of them.
        const image = await renderDesignCanvas(setPreview(set), 0, familyOf, 0.5, previewImageUrl)
        const blob = await new Promise<Blob>((resolve, reject) => image.toBlob(value => value ? resolve(value) : reject(new Error('export')), 'image/jpeg', 0.85))
        const form = new FormData()
        form.set('slug', set.slug)
        form.set('photos', JSON.stringify(uploaded.photos))
        form.set('file', blob, 'template.jpg')
        return copyTemplateSetAction(form)
      })().catch(() => ({ error: t('loadFailed') }))
      if ('error' in result) { setError(result.error); return }
      // Next keeps this page mounted (hidden) after navigating; a modal dialog left open would make the editor inert.
      dialog.current?.close()
      router.push(`/template/${result.id}`)
    })
  }

  return <div className="space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{t('setsTitle')}</h1>
      <p className="text-sm text-ink-muted">{t('setsIntro')}</p>
    </header>

    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {TEMPLATE_SETS.map(set => <li key={set.slug}>
        <button type="button" onClick={() => show(set)} aria-haspopup="dialog"
          className="group block w-full rounded-xl text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
          <SetPage doc={setPreview(set)} index={0} width={320} className="ring-accent group-hover:ring-2" />
          <span className="mt-2 block font-medium text-ink">{set.name[locale]}</span>
          <span className="block text-xs text-ink-muted">{t(`categories.${set.category}`)} · {t('setPages', { count: set.doc.pages.length })}</span>
        </button>
      </li>)}
    </ul>

    <dialog ref={dialog} aria-labelledby="template-set-heading" onClose={() => setOpen(null)}
      className="m-auto w-[min(72rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
      {open && <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="template-set-heading" className="text-lg font-semibold text-ink">{open.name[locale]}</h2>
            <p className="text-sm text-ink-muted">{open.description[locale]}</p>
          </div>
          <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()}
            className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"><X size={18} /></button>
        </div>
        <ol aria-label={t('setPreview', { name: open.name[locale] })} className="flex snap-x gap-3 overflow-x-auto pb-2">
          {open.doc.pages.map((page, index) => <li key={page.id} className="w-52 shrink-0 snap-start">
            <SetPage doc={setPreview(open)} index={index} width={416} retry />
            <span className="mt-1 block text-center text-xs text-ink-muted">{t('setSlide', { number: index + 1, total: open.doc.pages.length })}</span>
          </li>)}
        </ol>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()}
            className="rounded-lg px-4 py-2 text-sm font-medium text-ink hover:bg-zinc-100">{t('close')}</button>
          <button type="button" disabled={pending} onClick={() => use(open)}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-60">
            {pending ? t('usingTemplate') : t('useTemplate')}</button>
        </div>
      </div>}
    </dialog>
  </div>
}
