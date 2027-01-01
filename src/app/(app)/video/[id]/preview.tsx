'use client'

import { Maximize, Minimize, Pause, Play, ShieldCheck, SkipBack, StepBack, StepForward } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { VIDEO_SIZES, type Media } from '@/lib/video/doc'
import { FRAME_MS } from '@/lib/video/engine/arrange'
import { unsupportedCharacters } from '@/lib/video/engine/fonts'
import { supportsFilter } from '@/lib/video/engine/look'
import { activeClips, clipSpans, isVisible } from '@/lib/video/engine/time'
import { mediaAssetIds, pictureOf } from '@/lib/video/nested'
import { CanvasLayer } from './canvas-layer'
import { clock, cx, FOCUS, IconButton } from './controls'
import { useEditor } from './editor-context'
import { useShortcuts } from './shortcuts'
import { useOutOfFrame } from './use-boxes'
import { usePlayhead } from './use-player'

const noChange = () => () => undefined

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
  useShortcuts({ f: toggleFull, 'mod+shift+f': toggleFull }, finishAt === null)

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
    <section ref={frame} aria-label={t('label')} className={cx('relative flex min-h-0 min-w-0 flex-col', full ? 'bg-black' : 'bg-[var(--editor-stage)]')}>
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
          <IconButton icon={state === 'paused' ? Play : Pause} label={t(toggleKey)} keys="Space" disabled={!total} onClick={toggle} className="bg-[#fff] text-[#171827] hover:bg-[#e7e7f0]" />
          <Scrub playhead={playhead} total={total} seek={seek} label={k('position')} />
          <IconButton icon={Minimize} label={k('exit')} keys="F" onClick={toggleFull} className="text-white hover:bg-[#fff]/15" />
        </div>
      ) : (
        <div className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-hairline bg-white px-3 py-1">
          <Time playhead={playhead} total={total} />
          <Transport />
          <div className="flex items-center justify-end gap-0.5">
            {!!total && (
              <>
                <button type="button" title={k('ratio', { ratio: doc.ratio })} aria-label={k('ratio', { ratio: doc.ratio })} onClick={() => select(null)}
                  className={cx('flex h-7 items-center justify-center rounded-md border border-hairline px-1.5 text-[11px] font-semibold text-ink hover:bg-zinc-100', FOCUS)}>{doc.ratio}</button>
                {doc.ratio === '9:16' && <IconButton icon={ShieldCheck} label={k('safe')} active={safe} onClick={() => setSafe(!safe)} />}
                {canFill && <IconButton icon={Maximize} label={k('fullscreen')} keys="F" onClick={toggleFull} />}
              </>
            )}
          </div>
        </div>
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
  const missing = media.flatMap(mediaAssetIds).flatMap((id) => (files[id]?.url && files[id].status !== 'failed' ? [] : [files[id]?.status]))
  const picture = media.map(pictureOf).find((one) => one?.kind === 'image')
  const arrived = useArrived(picture && files[picture.assetId]?.url || undefined)
  const slow = useSlow(!arrived || state === 'loading')
  if (!missing.length && !slow) return null
  return (
    <p role="status" className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-lg bg-black/80 px-3 py-2 text-center text-sm text-white">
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
  return <p className="truncate text-xs text-ink-muted tabular-nums"><span className="font-semibold text-ink">{clock(usePlayhead(playhead), true)}</span> / {clock(total, true)}</p>
}

function Transport() {
  const { playhead, playing, total, seek, toggle } = useEditor()
  const t = useTranslations('video.kanvas')
  const preview = useTranslations('video.preview')
  const step = (by: number) => seek(Math.max(0, Math.min(total - FRAME_MS, playhead.get() + by)))
  return (
    <div className="flex items-center gap-0.5">
      <IconButton icon={SkipBack} label={t('toStart')} keys="Home" disabled={!total} onClick={() => seek(0)} className="max-lg:hidden" />
      <IconButton icon={StepBack} label={t('back')} keys="←" disabled={!total} onClick={() => step(-FRAME_MS)} className="max-lg:hidden" />
      <IconButton icon={playing ? Pause : Play} label={preview(playing ? 'pause' : 'play')} keys={t('spaceKey')} disabled={!total} onClick={toggle} className="[&>svg]:fill-current" />
      <IconButton icon={StepForward} label={t('forward')} keys="→" disabled={!total} onClick={() => step(FRAME_MS)} className="max-lg:hidden" />
    </div>
  )
}
