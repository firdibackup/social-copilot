'use client'

import { useLocale, useTranslations } from 'next-intl'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState } from 'react'
import { PiArrowsClockwise, PiPencilSimpleLine } from 'react-icons/pi'
import { voicesFor, type VoiceName } from '@/lib/video/options'
import { inLanguage, SUPER_PRESETS } from '@/lib/video/presets'
import { REEL_LENGTH_NAMES, type ReelLength } from '@/lib/video/reel-text'

// It brings the drawing engine along, which this page needs for nothing else.
const StylePreview = dynamic(() => import('./style-preview'), { ssr: false })

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const CHOICE = 'flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-hairline px-3 text-sm text-ink hover:border-accent/50 has-checked:border-accent has-checked:bg-accent-soft/45 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent'

/** What a story's Reels looks and sounds like, and what it costs, before anything starts. */
export function ReelDialog({ idea, language, busy, failure, tiktok, onMake, onClose }: {
  idea: { title: string }; language: string; busy: boolean; failure: string | null
  /** From a TikTok film: the brand's pillars to choose from, the matched one first chosen, and the owner's word that they may use the film. */
  tiktok?: { pillars: { id: string; name: string }[]; pillarId: string | null }
  onMake: (voice: VoiceName, music: boolean, textStyle: string, pillarId: string | null, length: ReelLength) => void; onClose: () => void
}) {
  const t = useTranslations('ideas.reel')
  const ref = useRef<HTMLDialogElement>(null)
  const voices = voicesFor(language)
  const [voice, setVoice] = useState<VoiceName>(voices[0].name)
  const [length, setLength] = useState<ReelLength>('ringkas')
  const [music, setMusic] = useState(true)
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const [style, setStyle] = useState(SUPER_PRESETS[0])
  const [pillarId, setPillarId] = useState(tiktok?.pillarId ?? '')
  useEffect(() => { ref.current?.showModal() }, [])

  return (
    <dialog ref={ref} aria-labelledby="reel-title" onCancel={(event) => { if (busy) event.preventDefault() }} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) event.currentTarget.close() }}
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[min(28rem,calc(100vw-1.5rem))] rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-[rgb(20_21_31/0.36)] backdrop:backdrop-blur-[3px]">
      <form onSubmit={(event) => { event.preventDefault(); onMake(voice, music, style.id, pillarId || null, length) }} className="space-y-4 p-5">
        <div>
          <h2 id="reel-title" className="text-lg font-semibold">{t('title')}</h2>
          <p className="mt-1 line-clamp-2 text-sm font-medium break-words">{idea.title}</p>
          <p className="mt-1 text-sm text-ink-muted">{t(tiktok ? 'explainTikTok' : 'explain')}</p>
        </div>
        {tiktok && tiktok.pillars.length > 0 && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">{t('pillar')}</span>
            <select value={pillarId} disabled={busy} onChange={(event) => setPillarId(event.target.value)}
              className={`h-11 w-full rounded-lg border border-hairline bg-white px-3 text-sm text-ink ${FOCUS}`}>
              {tiktok.pillars.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              <option value="">{t('pillarNone')}</option>
            </select>
          </label>
        )}
        <fieldset disabled={busy}>
          <legend className="mb-1.5 text-sm font-semibold">{t('length')}</legend>
          <div className="grid gap-2">
            {REEL_LENGTH_NAMES.map((name) => (
              <label key={name} className={CHOICE}>
                <input type="radio" name="length" checked={length === name} onChange={() => setLength(name)} className="size-4 shrink-0 accent-accent outline-none" />
                <span className="min-w-0 py-1.5"><span className="block font-medium">{t(`lengths.${name}.name`)}</span><span className="block text-xs text-ink-muted">{t(`lengths.${name}.hint`)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend className="mb-1.5 text-sm font-semibold">{t('style')}</legend>
          <div className="flex gap-3">
            <div className="aspect-9/16 w-36 shrink-0 self-start overflow-hidden rounded-lg border border-hairline bg-zinc-800"><StylePreview styleId={style.id} language={language === 'en' ? 'en' : 'id'} /></div>
            <div className="grid min-w-0 flex-1 content-start gap-1.5">
              {SUPER_PRESETS.map((preset) => (
                <label key={preset.id} className={`${CHOICE} min-h-8! py-1`}>
                  <input type="radio" name="style" checked={style === preset} onChange={() => setStyle(preset)} className="size-4 shrink-0 accent-accent outline-none" />
                  <span className="min-w-0 font-medium">{inLanguage(preset.name, locale)}</span>
                </label>
              ))}
            </div>
          </div>
          <p className="mt-1.5 min-h-8 text-xs text-ink-muted">{inLanguage(style.hint, locale)}. {t('styleLater')}</p>
        </fieldset>
        <fieldset disabled={busy}>
          <legend className="mb-1.5 text-sm font-semibold">{t('voice')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {voices.map(({ name, label }) => (
              <label key={name} className={CHOICE}>
                <input type="radio" name="voice" checked={voice === name} onChange={() => setVoice(name)} className="size-4 shrink-0 accent-accent outline-none" />
                <span className="min-w-0"><span className="block font-medium">{label}</span><span className="block text-xs text-ink-muted">{t(`sound.${label}`)}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend className="mb-1.5 text-sm font-semibold">{t('music')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {[true, false].map((on) => (
              <label key={String(on)} className={CHOICE}>
                <input type="radio" name="music" checked={music === on} onChange={() => setMusic(on)} className="size-4 shrink-0 accent-accent outline-none" />
                {t(on ? 'withMusic' : 'noMusic')}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-ink-muted">{t('calm')}</p>
        </fieldset>
        <div className="space-y-1 rounded-lg bg-zinc-100 px-3 py-2.5 text-[13px]">
          <p className="font-semibold">{t('credit')}</p>
          <p>{t(tiktok ? 'checkTikTok' : 'check')}</p>
        </div>
        {tiktok && (
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" required disabled={busy} className={`mt-0.5 size-5 shrink-0 accent-accent ${FOCUS}`} />
            <span>{t('rights')}</span>
          </label>
        )}
        {failure && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}
        <div className="sticky bottom-0 -mx-5 -mb-5 flex gap-2 border-t border-hairline bg-white px-5 py-3 sm:justify-end">
          <button type="button" disabled={busy} onClick={() => ref.current?.close()}
            className={`h-11 flex-1 rounded-lg border border-hairline bg-white px-4 text-sm font-semibold hover:bg-zinc-50 disabled:text-zinc-500 sm:flex-none ${FOCUS}`}>{t('cancel')}</button>
          <button disabled={busy}
            className={`inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-60 sm:flex-none ${FOCUS}`}>
            {busy ? <PiArrowsClockwise size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <PiPencilSimpleLine size={16} aria-hidden="true" />}
            {t(busy ? 'starting' : 'make')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
