'use client'

import { AudioLines, Clapperboard, ImagePlus, Loader2, Music, Trash2, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { plainUrl } from '@/lib/video/client'
import { openFilm, photoOfFilm } from '@/lib/video/cover-browser'
import { newId } from '@/lib/video/defaults'
import type { AudioItem, Clip, Crop, Overlay } from '@/lib/video/doc'
import { splitAt } from '@/lib/video/engine/arrange'
import { cutOut } from '@/lib/video/engine/cut'
import { beatsAt, beatsOf, joinsOnBeats, pauses, SPEED_CURVES, speedCurve, splitMany, spokenFiles, thinned, type Sound, type SpeedCurve } from '@/lib/video/engine/smart'
import { insertClip } from '@/lib/video/compose'
import { joinsOfFilm, listen } from '@/lib/video/smart-browser'
import { clipSpans } from '@/lib/video/timeline'
import { DOC_LIMITS } from '@/lib/video/validate'
import { cx, FOCUS, percent, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { Dial, Section } from './inspector-parts'
import { sourceLength } from './source-length'

/** Runs one thing at a time; what goes wrong is said, and nothing is changed. */
export function useWork() {
  const { say } = useEditor()
  const t = useTranslations('video.kanvas.smart')
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (name: string, work: () => Promise<void>) => {
    if (busy) return
    setBusy(name)
    try { await work() } catch { say(t('failed'), 'bad') } finally { setBusy(null) }
  }
  return { busy, run }
}

export function Tool({ icon: Icon, label, busy, disabled, onClick }: { icon: LucideIcon; label: string; busy?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-busy={busy} disabled={disabled || busy} onClick={onClick} className={cx(SECONDARY, 'h-9 w-full')}>
      {busy ? <Loader2 size={16} aria-hidden="true" className="motion-safe:animate-spin" /> : <Icon size={16} aria-hidden="true" />}{label}
    </button>
  )
}

/** Takes the pauses out of the whole video: pictures, voice, text and music close up together. */
export function PauseTool() {
  const { latest, files, edit, say, select, locked } = useEditor()
  const t = useTranslations('video.kanvas.smart')
  const { busy, run } = useWork()
  const remove = () => run('pauses', async () => {
    const sounds = new Map<string, Sound>()
    for (const id of spokenFiles(latest())) {
      const sound = files[id]?.url ? await listen(files[id].url) : null
      // A film without a sound track is quiet from start to end.
      if (sound) sounds.set(id, sound)
      else if (files[id]?.kind === 'video' && !files[id].hasAudio) sounds.set(id, { samples: new Float32Array(1), rate: 1 })
    }
    if (!sounds.size) return say(t('nothingSaid'))
    const found = pauses(latest(), sounds)
    if (!found.length) return say(t('noPauses'))
    select(null)
    edit((now) => cutOut(now, found, newId))
    say(t('pausesGone', { count: found.length, seconds: (found.reduce((sum, one) => sum + one.toMs - one.fromMs, 0) / 1000).toFixed(1) }))
  })
  return (
    <>
      <Tool icon={AudioLines} label={t(busy ? 'listening' : 'removePauses')} busy={!!busy} disabled={locked} onClick={() => void remove()} />
      <p className="text-xs leading-relaxed text-ink-muted">{t('pausesHint')}</p>
    </>
  )
}

/** The smart cuts of a film on the main track. */
export function FilmTools({ clip }: { clip: Clip }) {
  const { latest, files, edit, say, select, playhead, library, addFiles, locked, pause } = useEditor()
  const t = useTranslations('video.kanvas.smart')
  const { busy, run } = useWork()
  if (clip.media.kind !== 'video') return null
  const { assetId } = clip.media
  const url = files[assetId]?.url
  const spanNow = () => clipSpans(latest()).find((one) => one.clip.id === clip.id)

  const freeze = () => run('freeze', async () => {
    pause()
    const span = spanNow()
    const atMs = Math.round(playhead.get())
    if (!span || span.clip.media.kind !== 'video' || atMs < span.startMs || atMs > span.endMs) return say(t('playheadOutside'))
    const local = atMs - span.startMs
    const film = await openFilm(plainUrl(url!))
    const photo = await photoOfFilm(film, span.clip.media.trimStartMs + local * span.clip.media.speed)
    film.removeAttribute('src')
    film.load()
    await new Promise<void>((done) => {
      library.send([new File([photo], `${t('freezeName')}.jpg`, { type: 'image/jpeg' })], { from: 'media', done: (file) => {
        done()
        const there = spanNow()
        if (!there) return say(t('clipGone'), 'bad')
        const at = there.startMs + Math.min(local, there.clip.durationMs)
        const made = insertClip(splitAt(latest(), [clip.id], at, newId).doc, file, at, true)
        if (!made) return say(t('full'), 'bad')
        const { fit, focus, zoom, flipX, flipY, look, crop, credit, effects } = there.clip
        addFiles([file])
        edit(() => ({ ...made.doc, clips: made.doc.clips.map((one) => one.id === made.id ? { ...one, fit, focus, zoom, flipX, flipY, look, crop, credit, effects, motion: 'none' } : one) }))
        select(made.id)
        say(t('frozen'))
      } })
      say(t('freezing'))
      // An upload that fails says so in the Media panel; the button doesn't wait for it.
      setTimeout(done, 30_000)
    })
  })

  const scenes = () => run('scenes', async () => {
    const span = spanNow()
    if (span?.clip.media.kind !== 'video') return
    const { trimStartMs, speed } = span.clip.media
    const found = await joinsOfFilm(url!, trimStartMs, trimStartMs + span.clip.durationMs * speed)
    const there = spanNow()
    if (!found.length || !there) return say(t('noScenes'))
    const made = splitMany(latest(), clip.id, found.map((ms) => there.startMs + (ms - trimStartMs) / speed), newId)
    if (made.ids.length < 2) return say(t('noScenes'))
    edit(() => made.doc)
    select(clip.id)
    say(t('scenesCut', { count: made.ids.length }))
  })

  const curve = (name: SpeedCurve) => {
    const made = speedCurve(latest(), clip.id, name, newId)
    if (!made) return say(t('curveShort'))
    edit(() => made.doc)
    select(made.ids)
    say(t('curveDone'))
  }

  return (
    <Section title={t('title')}>
      <Tool icon={ImagePlus} label={t(busy === 'freeze' ? 'freezing' : 'freeze')} busy={busy === 'freeze'} disabled={locked || !url || !!busy} onClick={() => void freeze()} />
      <Tool icon={Clapperboard} label={t(busy === 'scenes' ? 'searching' : 'scenes')} busy={busy === 'scenes'} disabled={locked || !url || !!busy} onClick={() => void scenes()} />
      {clip.media.volume > 0 && files[assetId]?.hasAudio && <PauseTool />}
      <div role="group" aria-label={t('curve')} className="space-y-1.5">
        <p className="text-xs text-ink-muted">{t('curve')}</p>
        <div className="grid grid-cols-3 gap-1.5">
          {(Object.keys(SPEED_CURVES) as SpeedCurve[]).map((name) => (
            <button key={name} type="button" disabled={locked} onClick={() => curve(name)}
              className={cx('flex flex-col items-center gap-1 rounded-lg border border-hairline px-1 py-1.5 text-[11px] font-medium text-ink hover:border-accent disabled:opacity-40', FOCUS)}>
              <svg viewBox="-2 -2 64 28" aria-hidden="true" className="h-6 w-full text-accent"><polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" points={SPEED_CURVES[name].map(([x, speed]) => `${x * 60},${12 - Math.log2(speed) * 6}`).join(' ')} /></svg>
              {t(`curves.${name}`)}
            </button>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">{t('curveHint')}</p>
      </div>
    </Section>
  )
}

/** What a song can do for the cuts: marks on its beats, and joins that fall on them. */
export function BeatTools({ item }: { item: AudioItem }) {
  const { doc, latest, files, edit, say, locked } = useEditor()
  const t = useTranslations('video.kanvas.smart')
  const { busy, run } = useWork()
  const url = files[item.assetId]?.url
  const beats = async () => {
    const sound = await listen(url!)
    const now = latest().audio.find((one) => one.id === item.id)
    return sound && now ? beatsAt(now, beatsOf(sound)) : []
  }
  const mark = () => run('mark', async () => {
    const found = thinned(await beats(), DOC_LIMITS.markers)
    if (!found.length) return say(t('noBeats'))
    edit((now) => ({ ...now, markers: found }))
    say(t('beatsMarked', { count: found.length }))
  })
  const align = () => run('align', async () => {
    const found = await beats()
    if (!found.length) return say(t('noBeats'))
    const now = latest()
    const next = joinsOnBeats(now, found, (id) => sourceLength(now, id, files))
    edit(() => next)
    say(t('beatsAligned'))
  })
  return (
    <Section title={t('beats')}>
      <Tool icon={Music} label={t(busy === 'mark' ? 'listening' : 'markBeats')} busy={busy === 'mark'} disabled={locked || !url || !!busy} onClick={() => void mark()} />
      <Tool icon={Clapperboard} label={t(busy === 'align' ? 'listening' : 'alignBeats')} busy={busy === 'align'} disabled={locked || !url || !!busy || doc.clips.length < 2} onClick={() => void align()} />
      {!!doc.markers?.length && <Tool icon={Trash2} label={t('clearMarkers')} disabled={locked} onClick={() => edit((now) => ({ ...now, markers: undefined }))} />}
      <p className="text-xs leading-relaxed text-ink-muted">{t('beatsHint')}</p>
    </Section>
  )
}

const SIDES = ['left', 'right', 'top', 'bottom'] as const
const OTHER = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
const NONE: Crop = { left: 0, top: 0, right: 0, bottom: 0 }

/** Cuts the edges off a photo or film. */
export function CropFields({ item, change }: { item: Clip | Overlay; change: (crop: Crop | undefined, tag: string) => void }) {
  const t = useTranslations('video.kanvas.crop')
  const crop = item.crop ?? NONE
  return (
    <Section title={t('title')} open={!!item.crop}
      aside={item.crop && <button type="button" onClick={() => change(undefined, 'crop')} className={cx('rounded px-1 text-xs font-medium text-accent-deep hover:underline', FOCUS)}>{t('reset')}</button>}>
      {SIDES.map((side) => (
        <Dial key={side} label={t(side)} min={0} max={0.9} step={0.005} value={crop[side]} show={percent(crop[side])} reset={0} tag={`crop-${side}`} onChange={(value, tag) => {
          const next = { ...crop, [side]: Math.min(value, 0.89 - crop[OTHER[side]]) }
          change(SIDES.some((one) => next[one] > 0) ? next : undefined, tag)
        }} />
      ))}
    </Section>
  )
}
