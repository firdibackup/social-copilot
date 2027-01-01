'use client'

import { Component as ComponentIcon, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { COMPONENT_GROUPS, componentFrom, LOOK_SHOWN_MS, type ComponentLook } from '@/lib/video/component-looks'
import { emptyDoc } from '@/lib/video/defaults'
import { MAX_DEPTH, VIDEO_MAX_MS, VIDEO_SIZES, type Component, type VideoRatio } from '@/lib/video/doc'
import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { depthOf, fullLength, wholeFrame } from '@/lib/video/engine/components'
import { drawFrame } from '@/lib/video/engine/draw'
import { mediaAssetIds } from '@/lib/video/nested'
import type { SavedComponent, VideoMedia } from '@/lib/video/options'
import { inLanguage } from '@/lib/video/presets'
import { DOC_LIMITS } from '@/lib/video/validate'
import { cx, FOCUS, SECONDARY, Sided } from './controls'
import { useEditor } from './editor-context'
import { TileButton, useDocFonts, useTileSources } from './tiles'
import { COMPONENTS_CHANGED, useCommands } from './timeline-commands'

const PARTS = ['mine', ...COMPONENT_GROUPS.map(({ id }) => id)] as const
type Part = (typeof PARTS)[number]
const TILE = [224, 224] as const
const REST_MS = 2600
const LOOP_MS = 3600

/** Panel Komponen: several things that go in as one, ready-made or kept by the account, each to be opened and changed. */
export function ComponentsPanel() {
  const { selection, locked } = useEditor()
  const { combine } = useCommands()
  const t = useTranslations('video.komponen')
  const [part, setPart] = useState<Part>('name')
  const group = COMPONENT_GROUPS.find(({ id }) => id === part)
  return (
    <>
      <div className="px-4 pt-1 pb-3">
        <button type="button" disabled={locked || !selection.length} onClick={combine} title={t('combineHint')} className={cx(SECONDARY, 'h-10 w-full')}><ComponentIcon size={16} aria-hidden="true" />{t('combine')}</button>
      </div>
      <Sided label={t('groups.label')} value={part} options={PARTS.map((id) => [id, t(`groups.${id}`)] as const)} onChange={setPart}>
        <h3 className="text-[13px] font-semibold text-ink">{t(group ? 'addWith' : 'saved')}</h3>
        {group ? <Looks key={part} looks={group.looks} /> : <Mine />}
      </Sided>
    </>
  )
}

/** Puts a component on the frame from the playhead on, and selects it. */
function useAdd() {
  const { latest, playhead, edit, select, seek, addFiles, path, say } = useEditor()
  const t = useTranslations('video.komponen')
  return (media: Component, durationMs: number, files: VideoMedia[] = []) => {
    if (path.length + 1 + depthOf(media) > MAX_DEPTH) return say(t('problem.deep'), 'bad')
    if (latest().overlays.length >= DOC_LIMITS.overlays) return say(t('problem.full'), 'bad')
    const startMs = Math.max(0, Math.min(Math.round(playhead.get()), VIDEO_MAX_MS - durationMs))
    const item = wholeFrame(media, startMs, durationMs)
    if (files.length) addFiles(files)
    edit((now) => ({ ...now, overlays: [...now.overlays, item] }))
    select(item.id)
    // Its parts are still coming in on its first frame.
    seek(frameAtOrAfter(startMs + Math.min(1200, durationMs / 2)))
  }
}

const tile = (media: Component, ratio: VideoRatio) => ({ ...emptyDoc(ratio), background: '#52525b', overlays: [wholeFrame(media, 0, VIDEO_MAX_MS)] })
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2'

function Looks({ looks }: { looks: readonly ComponentLook[] }) {
  const { doc, locale } = useEditor()
  const add = useAdd()
  // In the middle of a square, where the whole of it is large enough to see.
  const tiles = useMemo(() => looks.map((look) => tile(componentFrom({ ...look, anchor: [look.anchor[0] < 0.3 ? 0.14 : 0.5, 0.5] }, '1:1', locale), '1:1')), [looks, locale])
  const sources = useTileSources({}, [], useDocFonts(tiles))
  return (
    <div className={GRID}>
      {looks.map((look, index) => (
        <TileButton key={look.id} size={TILE} rest={REST_MS} loop={LOOP_MS} label={inLanguage(look.name, locale)} draw={(ctx, ms) => drawFrame(ctx, tiles[index], ms, sources)} onClick={() => add(componentFrom(look, doc.ratio, locale), LOOK_SHOWN_MS)} />
      ))}
    </div>
  )
}

type Kept = { components: SavedComponent[]; media: VideoMedia[] }

function Mine() {
  const { say } = useEditor()
  const t = useTranslations('video')
  const [kept, setKept] = useState<Kept | 'failed' | null>(null)
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    videoApi<Kept>('components').then((answer) => { if (live) setKept(answer) }, () => { if (live) setKept((old) => old ?? 'failed') })
    const again = () => setRound((n) => n + 1)
    window.addEventListener(COMPONENTS_CHANGED, again)
    return () => { live = false; window.removeEventListener(COMPONENTS_CHANGED, again) }
  }, [round])
  const forget = async (id: string) => {
    try {
      await videoApi(`components/${id}`, { method: 'DELETE' })
      setKept((old) => (old && old !== 'failed' ? { ...old, components: old.components.filter((one) => one.id !== id) } : old))
      say(t('komponen.forgotten'))
    } catch (cause) {
      say(t(`errors.${errorCode(cause)}`), 'bad')
    }
  }
  if (!kept) return <p role="status" className="text-sm text-ink-muted">{t('komponen.loading')}</p>
  if (kept === 'failed') return (
    <div role="alert" className="space-y-2">
      <p className="text-sm text-ink-muted">{t('errors.connection')}</p>
      <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => { setKept(null); setRound((n) => n + 1) }}>{t('komponen.retry')}</button>
    </div>
  )
  if (!kept.components.length) return (
    <div className="rounded-xl border border-dashed border-zinc-300 px-4 py-6 text-center">
      <p className="text-sm font-medium text-ink">{t('komponen.empty')}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">{t('komponen.emptyHint')}</p>
    </div>
  )
  return <Saved kept={kept} forget={forget} />
}

function Saved({ kept: { components, media }, forget }: { kept: Kept; forget: (id: string) => Promise<void> }) {
  const { doc } = useEditor()
  const t = useTranslations('video.komponen')
  const add = useAdd()
  const [asked, setAsked] = useState<string | null>(null)
  const tiles = useMemo(() => components.map((one) => tile(one.media, doc.ratio)), [components, doc.ratio])
  const files = useMemo(() => Object.fromEntries(media.map((file) => [file.id, file])), [media])
  const fonts = useDocFonts(tiles)
  const sources = useTileSources(files, Object.keys(files), fonts)
  const { width, height } = VIDEO_SIZES[doc.ratio]
  const small = 224 / Math.min(width, height)
  return (
    <div className={GRID}>
      {components.map(({ id, name, media: component }, index) => (
        <div key={id} className="relative">
          <TileButton size={[Math.round(width * small), Math.round(height * small)]} rest={Math.min(REST_MS, fullLength(component) / 2)} loop={Math.min(LOOP_MS, fullLength(component))} label={name} className="w-full"
            draw={(ctx, ms) => drawFrame(ctx, tiles[index], ms, sources)} onClick={() => add(component, fullLength(component), media.filter((file) => mediaAssetIds(component).includes(file.id)))} />
          <button type="button" aria-label={t('forget', { name })} title={t('forget', { name })} onBlur={() => setAsked(null)} onClick={() => { if (asked === id) void forget(id); else setAsked(id) }}
            className={cx('absolute top-1 right-1 flex h-8 min-w-8 items-center justify-center rounded-lg px-1.5 text-xs font-semibold', asked === id ? 'bg-red-700 text-white' : 'bg-black/60 text-white hover:bg-black/80', FOCUS)}>
            {asked === id ? t('forgetSure') : <Trash2 size={14} aria-hidden="true" />}
          </button>
        </div>
      ))}
    </div>
  )
}
