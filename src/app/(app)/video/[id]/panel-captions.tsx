'use client'

import { useTranslations } from 'next-intl'
import { captionLines, rewriteLine } from '@/lib/video/compose'
import { CAPTION_PRESETS } from '@/lib/video/presets'
import { clock, Color, cx, FIELD, Group, percent, SECONDARY, Slider, Switch } from './controls'
import { useEditor } from './editor-context'

/** Panel Subtitle: the look of the captions and their words, line by line. */
export function CaptionsPanel() {
  const { doc, edit, seek, locale } = useEditor()
  const t = useTranslations('video.captionPanel')
  const { captions } = doc
  const set = (change: Partial<typeof captions>, name: string) => edit((now) => ({ ...now, captions: { ...now.captions, ...change } }), `captions:${name}`)
  const lines = captionLines(doc)
  return (
    <>
      <Group title={t('style')}>
        <Switch label={t('on')} on={captions.on} onChange={(on) => set({ on }, 'on')} />
        <div className="grid grid-cols-2 gap-2">
          {CAPTION_PRESETS.map((preset) => (
            <button key={preset.id} type="button" aria-pressed={captions.preset === preset.id} onClick={() => edit((now) => ({ ...now, captions: { ...now.captions, ...preset.look } }))}
              className={cx(SECONDARY, 'px-2', captions.preset === preset.id && 'border-accent bg-accent-soft text-accent-deep')}>{locale === 'en' ? preset.en : preset.name}</button>
          ))}
        </div>
        <Slider label={t('height')} min={0.1} max={0.9} step={0.01} value={captions.y} show={percent(captions.y)} onChange={(y) => set({ y }, 'y')} />
        <Slider label={t('size')} min={0.03} max={0.15} step={0.005} value={captions.style.size} show={String(Math.round(captions.style.size * 1080))} onChange={(size) => set({ style: { ...captions.style, size } }, 'size')} />
        <Slider label={t('perView')} min={1} max={8} value={captions.wordsPerView} onChange={(wordsPerView) => set({ wordsPerView }, 'perView')} />
        <Color label={t('color')} value={captions.style.color} onChange={(color) => set({ style: { ...captions.style, color } }, 'color')} />
        <Color label={t('highlight')} value={captions.highlight} onChange={(highlight) => set({ highlight }, 'highlight')} />
      </Group>
      <Group title={t('words')}>
        {!lines.length && <p className="text-sm text-ink-muted">{t('empty')}</p>}
        {lines.map((line) => {
          const text = line.words.map((word) => word.text).join(' ')
          return (
            <div key={`${line.startMs}:${text}`} className="flex items-center gap-2">
              <span aria-hidden="true" className="w-9 shrink-0 text-xs text-ink-muted tabular-nums">{clock(line.startMs)}</span>
              <input defaultValue={text} maxLength={300} aria-label={t('line', { time: clock(line.startMs, true) })} className={cx(FIELD, 'h-9')} onFocus={() => seek(line.startMs)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                onBlur={(event) => { const written = event.target.value; if (written.trim() !== text) edit((now) => rewriteLine(now, line.words, written)) }} />
            </div>
          )
        })}
      </Group>
    </>
  )
}
