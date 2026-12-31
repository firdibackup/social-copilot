'use client'

import { useTranslations } from 'next-intl'
import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { enterMsOf } from '@/lib/video/engine/anim'
import { VIDEO_MAX_MS } from '@/lib/video/doc'
import { newShape, SHAPE_GROUPS } from '@/lib/video/shapes'
import { DOC_LIMITS } from '@/lib/video/validate'
import type { ShapeKind } from '@/lib/shape-paths'
import { ShapeIcon } from '../../buat/layer-editor-shapes'
import { cx, FOCUS } from './controls'
import { useEditor } from './editor-context'

/** Panel Bentuk: boxes, lines and arrows drawn by the editor, to be stretched, coloured and outlined. */
export function ShapesPanel() {
  const { latest, playhead, edit, select, seek, say, locked } = useEditor()
  const t = useTranslations('video')
  const add = (kind: ShapeKind) => {
    const { overlays, ratio } = latest()
    if (overlays.length >= DOC_LIMITS.overlays) return say(t('komponen.problem.full'), 'bad')
    const item = newShape(kind, ratio, 0)
    item.startMs = Math.max(0, Math.min(Math.round(playhead.get()), VIDEO_MAX_MS - item.durationMs))
    edit((now) => ({ ...now, overlays: [...now.overlays, item] }))
    select(item.id)
    // On its first frame it is still coming in and can't be seen.
    seek(frameAtOrAfter(item.startMs + enterMsOf(item)))
  }
  return (
    <div className="space-y-4 px-4 pt-1 pb-4">
      <p className="text-[13px] leading-relaxed text-ink-muted">{t('bentuk.hint')}</p>
      {SHAPE_GROUPS.map(({ id, kinds }) => (
        <section key={id} className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink">{t(`bentuk.groups.${id}`)}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-2">
            {kinds.map((kind) => (
              <button key={kind} type="button" disabled={locked} onClick={() => add(kind)}
                className={cx('flex flex-col items-center gap-1 rounded-xl bg-zinc-100 px-1 pt-3 pb-2 text-ink hover:bg-accent-soft hover:text-accent-deep disabled:opacity-50', FOCUS)}>
                <ShapeIcon kind={kind} className="size-8" />
                <span className="line-clamp-2 text-center text-[11px] leading-tight">{t(`choices.shape.${kind}`)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
