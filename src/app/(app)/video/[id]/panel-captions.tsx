'use client'

import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { AudioLines, Download, Scissors, Type, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMemo, useRef, useState } from 'react'
import { CAPTION_GROUPS } from '@/lib/video/caption-looks'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { captionLines, placeTranscript, playedPart, rewriteLine } from '@/lib/video/compose'
import { newId } from '@/lib/video/defaults'
import { isStyled, type Captions, type CaptionWord, type VideoDoc } from '@/lib/video/doc'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { drawFrame } from '@/lib/video/engine/draw'
import type { VideoErrorCode, VideoMedia } from '@/lib/video/options'
import { CAPTION_PRESETS, inLanguage, SUPER_PRESETS, withLook, type CaptionPreset } from '@/lib/video/presets'
import { decodeText, fillerWords, placeSubtitles, readSubtitles, withoutFillers, writeSubtitles } from '@/lib/video/srt'
import { ALERT, Chips, clock, cx, FIELD, SECONDARY, Sided, Switch } from './controls'
import { useEditor } from './editor-context'
import { CAPTION_LOOP_MS, captionTile } from './tile-docs'
import { TileButton, useClipAtPlayhead, useDocFonts, useTileBackdrop } from './tiles'
import { WordsEditor } from './words-editor'

const SIZE = [264, 120] as const
/** The big words need a picture's own shape. */
const SUPER_SIZE = [162, 288] as const
const PARTS = ['auto', 'list', 'words', 'small', 'big'] as const
const SMALL = [{ id: 'own', presets: CAPTION_PRESETS }, ...CAPTION_GROUPS] as const

/** Two presets may share a `look.preset`; then the letters and the colour tell them apart. */
const isPicked = ({ look }: CaptionPreset, now: Captions) => now.preset === look.preset
  && (!isStyled(look.preset) || (now.highlight === look.highlight && Object.entries(look.style).every(([key, value]) => JSON.stringify(now.style[key as keyof typeof look.style]) === JSON.stringify(value))))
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
  const { doc, edit, seek, select, openPanel } = useEditor()
  const t = useTranslations('video')
  const { captions } = doc
  const lines = captionLines(doc)
  const [part, setPart] = useState<(typeof PARTS)[number]>(captions.words.length ? 'big' : 'auto')
  const [group, setGroup] = useState<(typeof SMALL)[number]['id']>(() => SMALL.find(({ presets }) => presets.some((preset) => isPicked(preset, captions)))?.id ?? 'own')
  const styles: readonly CaptionPreset[] = part === 'big' ? SUPER_PRESETS : SMALL.find(({ id }) => id === group)!.presets
  return (
    <Sided label={t('panels.captions')} value={part} options={PARTS.map((id) => [id, t(`captionPanel.parts.${id}`)] as const)} onChange={setPart}>
      <Switch label={t('captionPanel.on')} on={captions.on} onChange={(on) => edit((now) => ({ ...now, captions: { ...now.captions, on } }))} />
      {/* Stays: speech may still be written down behind another part. */}
      <div hidden={part !== 'auto'}><FromSpeech /></div>
      {part === 'words' && (captions.words.length ? <WordsEditor /> : (
        <>
          <p className="text-sm text-ink-muted">{t('kanvas.words.none')}</p>
          <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => setPart('auto')}>{t('captionPanel.parts.auto')}</button>
        </>
      ))}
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
          <SubtitleFiles />
        </div>
      )}
      {(part === 'big' || part === 'small') && (
        <>
          {part === 'small' && <Chips label={t('captionPanel.group')} value={group} options={SMALL.map(({ id }) => [id, t(`captionPanel.groups.${id}`)] as const)} onChange={setGroup} />}
          <Styles key={part === 'big' ? part : group} big={part === 'big'} presets={styles} />
          <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => select(CAPTIONS_ID)}><Type size={15} aria-hidden="true" />{t('kanvas.captionSettings')}</button>
        </>
      )}
    </Sided>
  )
}

function Styles({ big, presets }: { big: boolean; presets: readonly CaptionPreset[] }) {
  const { doc: { captions }, edit, locale } = useEditor()
  const docs = useMemo(() => presets.map((preset) => captionTile(preset, locale)), [presets, locale])
  const { sources, clips } = useTileBackdrop(useDocFonts(docs), CAPTION_LOOP_MS)
  return (
    <div className={cx('grid gap-2', big ? 'grid-cols-[repeat(auto-fill,minmax(5rem,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]')}>
      {presets.map((preset, index) => (
        <TileButton key={preset.id} size={big ? SUPER_SIZE : SIZE} rest={big ? CAPTION_LOOP_MS - 100 : 700} loop={CAPTION_LOOP_MS} label={inLanguage(preset.name, locale)} title={inLanguage(preset.hint, locale)} aria-pressed={isPicked(preset, captions)}
          draw={(ctx, ms) => drawFrame(ctx, { ...docs[index], clips }, ms, sources)} onClick={() => edit((now) => ({ ...now, captions: withLook(now.captions, preset.look) }))} />
      ))}
    </div>
  )
}

const FILE_MAX_BYTES = 1024 * 1024

/** Subtitles from a file and to one, and the filler words out of the video. */
function SubtitleFiles() {
  const { doc, edit, say } = useEditor()
  const t = useTranslations('video.captionPanel')
  const chooser = useRef<HTMLInputElement>(null)
  const fillers = fillerWords(doc)
  const hasWords = doc.captions.words.length > 0
  const read = async (file: File) => {
    if (file.size > FILE_MAX_BYTES) return say(t('bigFile'), 'bad')
    const lines = readSubtitles(decodeText(new Uint8Array(await file.arrayBuffer())))
    if (!lines.length) return say(t('badFile'), 'bad')
    edit((now) => placeSubtitles(now, lines))
    say(t('imported', { count: lines.length }))
  }
  const save = (kind: 'srt' | 'vtt') => {
    const url = URL.createObjectURL(new Blob([writeSubtitles(doc, kind)], { type: kind === 'srt' ? 'application/x-subrip' : 'text/vtt' }))
    Object.assign(document.createElement('a'), { href: url, download: `subtitle.${kind}` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const clean = () => {
    if (!withoutFillers(doc, newId)) return say(t('fillersMany'), 'bad')
    edit((now) => withoutFillers(now, newId) ?? now)
    say(t('fillersDone'))
  }
  return (
    <div className="space-y-2 border-t border-hairline pt-3">
      {fillers.length > 0 && (
        <>
          <button type="button" className={cx(SECONDARY, 'w-full')} onClick={clean}><Scissors size={15} aria-hidden="true" />{t('fillers', { count: fillers.length })}</button>
          <p className="text-xs leading-relaxed text-ink-muted">{t('fillersHint', { words: [...new Set(fillers.map((word) => word.text.toLowerCase().replace(/[^\p{L}]+/gu, '')))].join(', ') })}</p>
        </>
      )}
      <input ref={chooser} type="file" accept=".srt,.vtt,.txt" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file) }} />
      <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => chooser.current?.click()}><Upload size={15} aria-hidden="true" />{t('import')}</button>
      {hasWords && (
        <>
          <p className="text-xs text-ink-muted">{t('importHint')}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['srt', 'vtt'] as const).map((kind) => (
              <button key={kind} type="button" className={cx(SECONDARY, 'px-2! text-[13px]! whitespace-nowrap')} onClick={() => save(kind)}><Download size={15} className="shrink-0" aria-hidden="true" />{t(kind === 'srt' ? 'exportSrt' : 'exportVtt')}</button>
            ))}
          </div>
        </>
      )}
    </div>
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
