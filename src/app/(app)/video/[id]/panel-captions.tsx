'use client'

import type { Locale } from '@/i18n/locale-config'
import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { AudioLines, Type } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { captionLines, placeTranscript, playedPart, rewriteLine } from '@/lib/video/compose'
import { emptyDoc } from '@/lib/video/defaults'
import type { Captions, CaptionWord, VideoDoc } from '@/lib/video/doc'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { drawFrame } from '@/lib/video/engine/draw'
import type { VideoErrorCode, VideoMedia } from '@/lib/video/options'
import { CAPTION_PRESETS, CAPTION_SAMPLE, inLanguage, SUPER_PRESETS, type CaptionPreset } from '@/lib/video/presets'
import { ALERT, clock, cx, FIELD, SECONDARY, Sided, Switch } from './controls'
import { useEditor } from './editor-context'
import { TileButton, useClipAtPlayhead, useDocFonts, useTileBackdrop } from './tiles'

const SIZE = [264, 120] as const
const LOOP_MS = 1800
/** The big words need a picture's own shape. */
const SUPER_SIZE = [162, 288] as const
const PARTS = ['auto', 'list', 'small', 'big'] as const
const PRESETS = [...SUPER_PRESETS, ...CAPTION_PRESETS]

function sample(preset: CaptionPreset, locale: Locale): VideoDoc {
  const isBig = SUPER_PRESETS.includes(preset)
  const doc = emptyDoc(isBig ? '9:16' : '1:1')
  const words = inLanguage(CAPTION_SAMPLE, locale).split(' ').map((text, i, all) => ({ text, startMs: Math.round(i * LOOP_MS / all.length), endMs: Math.round((i + 1) * LOOP_MS / all.length) }))
  const { look } = preset
  if (isBig) return { ...doc, background: '#52525b', captions: { ...doc.captions, ...look, words } }
  return { ...doc, background: '#27272a', captions: { ...doc.captions, ...look, on: true, words, y: 0.5, style: { ...look.style, size: Math.min(0.14, look.style.size * 1.55) } } }
}

/** Two presets may share a `look.preset`; then the letters and the colour tell them apart. */
const isPicked = ({ look }: CaptionPreset, now: Captions) => now.preset === look.preset
  && (!SUPER_PRESETS.some((one) => one.look.preset === look.preset) || (now.highlight === look.highlight && now.style.font === look.style.font))

/** The recordings whose speech can be written down: films with their own sound, and the owner's own recordings. */
function heardIn(doc: VideoDoc, files: Record<string, VideoMedia>): string[] {
  const speaks = (id: string) => {
    const part = playedPart(doc, id)
    return !!part && !!files[part.assetId]?.hasAudio
  }
  return [...doc.clips.map((clip) => clip.id), ...doc.overlays.map((item) => item.id), ...doc.audio.filter((item) => item.role === 'voice' && !item.voice).map((item) => item.id)].filter(speaks)
}

/** Panel Subtitle (SPEK-UI 8.4): on or off, the style, and the words line by line. */
export function CaptionsPanel() {
  const { doc, edit, seek, select, openPanel, locale } = useEditor()
  const t = useTranslations('video')
  const { captions } = doc
  const docs = useMemo(() => PRESETS.map((preset) => sample(preset, locale)), [locale])
  const fonts = useDocFonts(docs)
  const { sources, clips } = useTileBackdrop(fonts, LOOP_MS)
  const lines = captionLines(doc)
  const [part, setPart] = useState<(typeof PARTS)[number]>(captions.words.length ? 'big' : 'auto')
  const styles = part === 'big' ? SUPER_PRESETS : CAPTION_PRESETS
  return (
    <Sided label={t('panels.captions')} value={part} options={PARTS.map((id) => [id, t(`captionPanel.parts.${id}`)] as const)} onChange={setPart}>
      <Switch label={t('captionPanel.on')} on={captions.on} onChange={(on) => edit((now) => ({ ...now, captions: { ...now.captions, on } }))} />
      {/* Stays: speech may still be written down behind another part. */}
      <div hidden={part !== 'auto'}><FromSpeech /></div>
      {part === 'list' && (
        <div className="space-y-3">
          {!lines.length && (
            <>
              <p className="text-sm text-ink-muted">{t('kanvas.noCaptions')}</p>
              <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => openPanel('script')}>{t('kanvas.writeScript')}</button>
            </>
          )}
          {lines.map((line) => {
            const text = line.words.map((word) => word.text).join(' ')
            return (
              <div key={`${line.startMs}:${text}`} className="flex items-center gap-2">
                <span aria-hidden="true" className="w-9 shrink-0 text-xs text-ink-muted tabular-nums">{clock(line.startMs)}</span>
                <input defaultValue={text} maxLength={300} aria-label={t('captionPanel.line', { time: clock(line.startMs, true) })} className={cx(FIELD, 'h-9')} onFocus={() => seek(frameAtOrAfter(line.startMs))}
                  onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  onBlur={(event) => {
                    const written = event.target.value
                    if (written.trim() === text) return
                    // A longer line may split in two and keep its first words, and so this input: it must not keep the
                    // rest too, or leaving it again would write those words twice.
                    event.target.value = text
                    edit((now) => rewriteLine(now, line.words, written))
                  }} />
              </div>
            )
          })}
        </div>
      )}
      {(part === 'big' || part === 'small') && (
        <>
          <div className={cx('grid gap-2', part === 'big' ? 'grid-cols-[repeat(auto-fill,minmax(5rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]')}>
            {styles.map((preset) => (
              <TileButton key={preset.id} size={part === 'big' ? SUPER_SIZE : SIZE} rest={part === 'big' ? LOOP_MS - 100 : 700} loop={LOOP_MS} label={inLanguage(preset.name, locale)} title={inLanguage(preset.hint, locale)} aria-pressed={isPicked(preset, captions)}
                draw={(ctx, ms) => drawFrame(ctx, { ...docs[PRESETS.indexOf(preset)], clips }, ms, sources)} onClick={() => edit((now) => ({ ...now, captions: { ...now.captions, ...preset.look } }))} />
            ))}
          </div>
          <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => select(CAPTIONS_ID)}><Type size={15} aria-hidden="true" />{t('kanvas.captionSettings')}</button>
        </>
      )}
    </Sided>
  )
}

/** Writes down what is said in the selected recording, or in the one at the playhead. */
function FromSpeech() {
  const { doc, files, edit, selectedId, locale, say, openPanel } = useEditor()
  const t = useTranslations('video')
  const under = useClipAtPlayhead()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const candidates = heardIn(doc, files)
  const target = [selectedId, under].find((id) => id && candidates.includes(id)) ?? candidates[0]
  if (!target) return (
    <div className="space-y-3">
      <p className="text-sm text-ink-muted">{t('kanvas.noSpeech')}</p>
      <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => openPanel('script')}>{t('kanvas.writeScript')}</button>
    </div>
  )
  const clip = doc.clips.findIndex((one) => one.id === target)
  const listen = async () => {
    const part = playedPart(doc, target)
    if (!part) return
    setBusy(true)
    setError(null)
    try {
      const body = { assetId: part.assetId, startMs: Math.round(part.fromMs), endMs: Math.round(Math.min(files[part.assetId].durationMs, part.fromMs + part.durationMs * part.speed)), language: locale }
      const { jobId } = await videoApi<{ jobId: string }>('subtitle', { method: 'POST', body })
      const { words } = (await followJob(jobId)).result as { words: CaptionWord[] }
      // Onto the document as it is now: the recording may have been moved or trimmed while it was heard.
      edit((now) => placeTranscript(now, target, words))
      say(t('kanvas.heard'))
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <h3 className="text-[13px] font-semibold text-ink">{t('kanvas.fromSpeech')}</h3>
      <p className="text-xs leading-relaxed text-ink-muted">{clip >= 0 ? t('kanvas.fromClip', { number: clip + 1 }) : t('kanvas.fromRecording')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      <button type="button" disabled={busy} className={cx(SECONDARY, 'w-full')} onClick={listen}><AudioLines size={15} aria-hidden="true" />{t(busy ? 'kanvas.listening' : 'kanvas.makeCaptions')}</button>
    </div>
  )
}
