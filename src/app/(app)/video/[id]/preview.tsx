'use client'

import { Maximize, Minimize, Pause, Play, ShieldCheck } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { VIDEO_SIZES, type Media } from '@/lib/video/doc'
import { unsupportedCharacters } from '@/lib/video/engine/fonts'
import { supportsFilter } from '@/lib/video/engine/look'
import { activeClips, clipSpans, isVisible } from '@/lib/video/engine/time'
import { CanvasLayer } from './canvas-layer'
import { clock, cx, FOCUS, IconButton } from './controls'
import { useEditor } from './editor-context'
import { useShortcuts } from './shortcuts'
import { useOutOfFrame } from './use-boxes'
import { usePlayhead } from './use-player'

const noChange = () => () => undefined
const CORNER = 'bg-white/90 text-ink shadow-sm hover:bg-white'

export function Preview() {
  const { canvasRef, doc, playhead, state, toggle, seek, select, total, finishAt, say } = useEditor()
  const t = useTranslations('video.preview')
  const k = useTranslations('video.kanvas')
  const frame = useRef<HTMLElement>(null)
  const [safe, setSafe] = useState(false)
  const [full, setFull] = useState(false)
  // An iPhone can only show a video element on the full screen, not this canvas.
  const canFill = useSyncExternalStore(noChange, () => document.fullscreenEnabled, () => false)
  const { width, height } = VIDEO_SIZES[doc.ratio]

  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  const toggleFull = () => {
    if (!canFill) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void frame.current?.requestFullscreen()
  }
  useShortcuts({ f: toggleFull }, finishAt === null)

  // An older Safari draws without filters: say it once, the finished video has them.
  const told = useRef(false)
  const filtered = [...doc.clips, ...doc.overlays].some((item) => item.look.filter !== 'none' || item.look.brightness !== 0 || item.look.contrast !== 0 || item.look.saturation !== 0)
  useEffect(() => {
    if (told.current || !filtered) return
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx && !supportsFilter(ctx)) { told.current = true; say(k('noFilter')) }
  }, [filtered, say, k])

  const toggleKey = state === 'paused' ? 'play' : 'pause'
  return (
    <section ref={frame} aria-label={t('label')} className={cx('relative flex min-h-0 min-w-0 flex-col', full ? 'bg-black' : 'bg-zinc-100')}>
      {!full && <Warnings />}
      <div className="flex min-h-0 flex-1 items-center justify-center p-3 [container-type:size]" onPointerDown={(event) => { if (event.target === event.currentTarget) select(null) }}>
        <div className="relative" style={{ aspectRatio: `${width} / ${height}`, height: `min(100cqh, 100cqw * ${height / width})` }}>
          <canvas ref={canvasRef} role="img" aria-label={t('label')} className="block size-full rounded-lg bg-black shadow-sm" />
          {total ? <Missing /> : <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{t('empty')}</p>}
          {!full && <CanvasLayer safe={safe} />}
        </div>
      </div>
      {full ? (
        <div className="flex shrink-0 items-center gap-3 px-4 pb-3 text-white">
          <IconButton icon={state === 'paused' ? Play : Pause} label={t(toggleKey)} keys="Space" disabled={!total} onClick={toggle} className="bg-white text-ink hover:bg-zinc-200" />
          <Scrub playhead={playhead} total={total} seek={seek} label={k('position')} />
          <IconButton icon={Minimize} label={k('exit')} keys="F" onClick={toggleFull} className="text-white hover:bg-white/15" />
        </div>
      ) : (
        <>
          {!!total && (
            <div className="absolute right-3 bottom-3 flex flex-col gap-1.5 max-lg:bottom-14">
              <button type="button" title={k('ratio', { ratio: doc.ratio })} aria-label={k('ratio', { ratio: doc.ratio })} onClick={() => select(null)}
                className={cx('flex size-9 items-center justify-center rounded-lg text-[11px] font-semibold', CORNER, FOCUS)}>{doc.ratio}</button>
              {doc.ratio === '9:16' && <IconButton icon={ShieldCheck} label={k('safe')} active={safe} onClick={() => setSafe(!safe)} className={safe ? 'shadow-sm' : CORNER} />}
              {canFill && <IconButton icon={Maximize} label={k('fullscreen')} keys="F" onClick={toggleFull} className={CORNER} />}
            </div>
          )}
          <div className="flex shrink-0 items-center justify-center gap-2 pb-2 lg:hidden">
            <IconButton icon={state === 'paused' ? Play : Pause} label={t(toggleKey)} keys="Space" disabled={!total} onClick={toggle} className="bg-ink text-white hover:bg-zinc-700" />
            <Time playhead={playhead} total={total} />
          </div>
        </>
      )}
    </section>
  )
}

/** What would come out wrong in the finished video, said before it is made. */
function Warnings() {
  const { doc, select } = useEditor()
  const t = useTranslations('video.kanvas')
  const missing = useMemo(() => unsupportedCharacters(doc), [doc])
  const [out] = useOutOfFrame(doc)
  if (!missing.length && !out) return null
  return (
    <div role="status" className="mx-3 mt-2 shrink-0 space-y-1 rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">
      {!!missing.length && <p>{t('unsupported', { characters: missing.slice(0, 8).join(' ') })}</p>}
      {out && <p>{t('outOfFrame')} <button type="button" onClick={() => select(out.id)} className={cx('rounded font-semibold underline', FOCUS)}>{t('showText')}</button></p>}
    </div>
  )
}

/** Whether the browser has the picture. The player asks for the same link, so it is fetched once. */
function useArrived(url: string | undefined) {
  const [arrived, setArrived] = useState<string>()
  useEffect(() => {
    if (!url) return
    const image = Object.assign(new Image(), { crossOrigin: 'anonymous', src: url })
    image.onload = image.onerror = () => setArrived(url)
    return () => { image.onload = image.onerror = null }
  }, [url])
  return !url || arrived === url
}

/** `busy`, once it lasts long enough to wonder about. */
function useSlow(busy: boolean) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => setSlow(true), 400)
    return () => { clearTimeout(timer); setSlow(false) }
  }, [busy])
  return busy && slow
}

/** Says why a part of the picture is not there yet. */
function Missing() {
  const { doc, playhead, files, state } = useEditor()
  const t = useTranslations('video.kanvas')
  const ms = usePlayhead(playhead)
  const media: Media[] = [
    ...[activeClips(clipSpans(doc), ms)?.current.clip].flatMap((clip) => (clip ? [clip.media] : [])),
    ...doc.overlays.filter((item) => isVisible(item, ms)).map((item) => item.media),
  ]
  const missing = media.flatMap((one) => (one.kind === 'color' || (files[one.assetId]?.url && files[one.assetId].status !== 'failed') ? [] : [files[one.assetId]?.status]))
  const picture = media.find((one) => one.kind === 'image')
  const arrived = useArrived(picture && files[picture.assetId]?.url || undefined)
  const slow = useSlow(!arrived || state === 'loading')
  if (!missing.length && !slow) return null
  return (
    <p role="status" className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-lg bg-zinc-800/90 px-3 py-2 text-center text-sm text-white">
      {t(missing.includes('failed') ? 'broken' : missing.length ? 'preparing' : 'loading')}
    </p>
  )
}

function Scrub({ playhead, total, seek, label }: { playhead: Parameters<typeof usePlayhead>[0]; total: number; seek: (ms: number) => void; label: string }) {
  const ms = usePlayhead(playhead)
  return (
    <>
      <input type="range" aria-label={label} min={0} max={total} step={1} value={Math.round(ms)} onChange={(event) => seek(Number(event.target.value))} className={cx('h-5 flex-1 accent-accent', FOCUS)} />
      <span className="text-xs tabular-nums">{clock(ms, true)} / {clock(total)}</span>
    </>
  )
}

function Time({ playhead, total }: { playhead: Parameters<typeof usePlayhead>[0]; total: number }) {
  return <span className="w-24 text-center text-xs text-ink-muted tabular-nums">{clock(usePlayhead(playhead), true)} / {clock(total)}</span>
}
