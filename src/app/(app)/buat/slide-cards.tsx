'use client'

import { ImageIcon, Plus, Trash2 } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'
import { MAX_SLIDES } from '@/lib/image-options'
import type { ChatTarget } from '@/lib/buat-chat-options'
import { slideProblem, type ScriptSlide } from '@/lib/script-options'
import { FIRST_SLIDE } from './first-slide'
import { isBlankSlide } from './script-text'
import { PhotoCallout } from './slide-photo-help'
import { SlidePhotoRow } from './slide-photo-row'
import { usePhotoCall } from './use-photo-call'
import type { SlidePhotos } from './use-slide-photos'

const FIELD = 'block w-full resize-none border-0 p-0 text-base leading-relaxed [field-sizing:content] placeholder:text-ink-soft focus:outline-none md:text-sm'

interface SlideCardsProps {
  slides: readonly ScriptSlide[]
  onChange: (slides: ScriptSlide[]) => void
  readOnly: boolean
  /** The slides Mimo just changed, by index, and how they read before. */
  changed: ReadonlySet<number>
  before: readonly ScriptSlide[]
  /** The part the owner touched, which the chat is then about. */
  target: ChatTarget | null
  onTarget: (target: ChatTarget) => void
  /** The photo each slide shows, and what the owner can do with it. */
  photos: SlidePhotos
  /** Closes the one explanation under Slide 1's photo; null while there is none. */
  callout: (() => void) | null
}

/** What the picture note says, and that the owner said it. */
const asked = (visual: string) => ({ visual, visualAsked: visual.trim() ? true as const : undefined })

interface PictureNoteProps {
  index: number
  value: string
  onChange: (value: string) => void
  onFocus: () => void
  photos: SlidePhotos
  readOnly: boolean
  className: string
}

/** What a slide's picture shows, in the owner's words; "@" calls one of their photos. */
function PictureNote({ index, value, onChange, onFocus, photos, readOnly, className }: PictureNoteProps) {
  const t = useTranslations('editor.slideCards')
  const call = usePhotoCall({ value, index, photos, disabled: readOnly, onText: onChange, onCall: (visual, id) => photos.call(index, id, asked(visual)) })
  return (
    <>
      <label className="block">
        <span className="block text-xs font-medium text-ink-muted">{t('picture')}</span>
        <textarea
          rows={1}
          data-petunjuk-gambar={index + 1}
          value={value}
          readOnly={readOnly}
          onChange={(event) => { call.typed(event); onChange(event.target.value) }}
          onKeyDown={call.onKeyDown}
          aria-label={t('pictureLabel', { number: index + 1 })}
          placeholder={t('pictureEmpty')}
          onFocus={onFocus}
          {...call.field}
          className={`${FIELD} mt-0.5 text-ink ${className}`}
        />
      </label>
      {call.list}
    </>
  )
}

/** The carousel before it is drawn: per slide what it says and what its picture shows, both the owner's to change. */
export function SlideCards({ slides, onChange, readOnly, changed, before, target, onTarget, photos, callout }: SlideCardsProps) {
  const t = useTranslations('editor.slideCards')
  const photoText = useTranslations('editor.slidePhotos')
  const locale = useLocale()
  const list = useRef<HTMLOListElement>(null)
  const put = (at: number, next: Partial<ScriptSlide>) => onChange(slides.map((slide, index) => (index === at ? { ...slide, ...next } : slide)))

  // Mimo's change may be out of sight.
  const marked = [...changed].join()
  const shown = useRef(marked)
  useEffect(() => {
    if (shown.current === marked) return
    shown.current = marked
    if (marked) list.current?.children[Number(marked.split(',')[0])]?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [marked])
  const mark = (at: number, field: 'title' | 'body' | 'visual') =>
    changed.has(at) && (before.length !== slides.length || (before[at][field] ?? '') !== (slides[at][field] ?? '')) ? 'rounded-sm bg-accent-soft ring-4 ring-accent-soft' : 'bg-transparent'

  // Nothing to explain where Slide 1 shows no photo, or one that was deleted: it waits until there is.
  const first = photos.slides?.[0]?.photos
  const explaining = callout && (first || photos.ready) && photos.room(0) !== 0 && !(first?.list.length && first.list.every((photo) => photos.isDeleted(photo.id))) ? callout : null

  return (
    <div className="flex flex-col gap-3">
      <ol ref={list} className="flex flex-col gap-3">
        {slides.map((slide, index) => {
          const number = index + 1
          const blank = isBlankSlide(slide)
          const problem = blank ? null : slideProblem(slide, number, slides.length === 1, locale)
          return (
            <li
              key={index}
              {...(index === 0 && { [FIRST_SLIDE]: '' })}
              className={`scroll-mt-3 rounded-2xl border bg-white p-4 transition-colors ${target?.slide === index ? 'border-accent' : 'border-hairline focus-within:border-zinc-400'}`}
            >
              <div className="flex min-h-10 items-center gap-2 md:min-h-8">
                <h3 className="text-xs font-semibold text-accent">Slide {number}</h3>
                {slide.label && <span className="min-w-0 truncate text-xs text-ink-muted">{slide.label === 'Hook' ? t('opening') : slide.label === 'CTA' ? t('closing') : slide.label}</span>}
                {changed.has(index) && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">{t('changed')}</span>}
                {slides.length > 1 && !readOnly && (
                  <button
                    type="button"
                    onClick={() => onChange(slides.filter((_, at) => at !== index))}
                    aria-label={t('remove', { number })}
                    title={t('remove', { number })}
                    className="-mr-2 ml-auto flex size-10 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-zinc-100 hover:text-ink md:size-8"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <textarea
                rows={1}
                value={slide.title}
                readOnly={readOnly}
                onChange={(event) => put(index, { title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
                aria-label={t('titleLabel', { number })}
                placeholder={t('title')}
                onFocus={() => onTarget({ slide: index, part: 'slide' })}
                className={`${FIELD} mt-1 font-semibold text-ink ${mark(index, 'title')}`}
              />
              <textarea
                rows={1}
                value={slide.body}
                readOnly={readOnly}
                onChange={(event) => put(index, { body: event.target.value })}
                aria-label={t('bodyLabel', { number })}
                placeholder={t('body')}
                onFocus={() => onTarget({ slide: index, part: 'slide' })}
                className={`${FIELD} mt-1 text-ink ${mark(index, 'body')}`}
              />
              {photos.room(index) === 0 ? (
                <p className="mt-3 text-xs text-ink-muted">{[photoText('noSlot'), slide.photos?.list.length ? photoText('noSlotKept') : null].filter(Boolean).join(' ')}</p>
              ) : (
              <div className="mt-3 flex gap-2.5 rounded-xl bg-zinc-50 px-3 py-2.5">
                <ImageIcon size={16} className="mt-0.5 shrink-0 text-ink-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <PictureNote index={index} value={slide.visual ?? ''} photos={photos} readOnly={readOnly} onFocus={() => onTarget({ slide: index, part: 'picture' })}
                    onChange={(visual) => put(index, asked(visual))} className={mark(index, 'visual')} />
                  <SlidePhotoRow tools={photos} index={index} readOnly={readOnly} asked={changed.has(index)} onLook={explaining ?? undefined} />
                  {index === 0 && explaining && <PhotoCallout ai={!slide.photos?.list.length} onClose={explaining} />}
                </div>
              </div>
              )}
              {(problem || (blank && slides.length > 1)) && (
                <p role={problem ? 'alert' : undefined} className={`mt-2 text-xs ${problem ? 'text-red-700' : 'text-ink-muted'}`}>{problem ?? t('blank')}</p>
              )}
            </li>
          )
        })}
      </ol>
      {slides.length < MAX_SLIDES && !readOnly && (
        <button
          type="button"
          onClick={() => {
            onChange([...slides, { label: '', title: '', body: '', photos: { by: 'auto', list: [] } }])
            // The new card's title, once it is there.
            requestAnimationFrame(() => list.current?.lastElementChild?.querySelector('textarea')?.focus())
          }}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border border-dashed border-zinc-300 text-sm font-medium text-ink-muted transition-colors hover:border-zinc-400 hover:text-ink"
        >
          <Plus size={16} aria-hidden="true" />
          {t('add')}
        </button>
      )}
    </div>
  )
}
