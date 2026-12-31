'use client'

import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { around, hasLayer } from '@/lib/video/engine/layers'
import { cx, FOCUS, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { Section, Swatch } from './inspector-parts'
import { useMediaName } from './media-name'
import { useCommands } from './timeline-commands'
import { SHIFTS } from './timeline-menu'

const ICON = { front: ArrowUpToLine, forward: ArrowUp, backward: ArrowDown, back: ArrowDownToLine }

/** Puts what is selected over or under the rest, with a list of what shows at the same time. The top one is in front. */
export function LayerOrder({ id }: { id?: string }) {
  const { doc, select, selection, locked } = useEditor()
  const { order } = useCommands()
  const t = useTranslations('video.lapis')
  const tl = useTranslations('video.timeline')
  const nameOf = useMediaName()
  if (!hasLayer(doc, selection)) return null
  const near = id ? around(doc, id) : []
  return (
    <Section title={t('title')}>
      <div className="grid grid-cols-4 gap-1.5">
        {SHIFTS.map(([where]) => {
          const Icon = ICON[where]
          return (
            <button key={where} type="button" disabled={locked} title={t(where)} aria-label={t(where)} onClick={() => order(where)} className={cx(SECONDARY, 'h-14 flex-col gap-1 px-1 text-[11px] leading-tight')}>
              <Icon size={16} className="shrink-0" aria-hidden="true" />{t(`short.${where}`)}
            </button>
          )
        })}
      </div>
      {near.length > 1 && (
        <div>
          <p className="mb-1.5 text-xs text-ink-muted">{t('listHint')}</p>
          <ol className="max-h-44 overflow-y-auto rounded-lg border border-hairline p-1">
            {near.map((layer) => (
              <li key={layer.id}>
                <button type="button" aria-current={layer.id === id} onClick={() => select(layer.id)}
                  className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]', layer.id === id ? 'bg-accent-soft font-semibold text-accent-deep' : 'text-ink hover:bg-zinc-100', FOCUS)}>
                  {layer.kind === 'overlay' && <Swatch media={layer.item.media} />}
                  <span className="truncate">{layer.kind === 'overlay' ? nameOf(layer.item) : layer.item?.text ?? tl('captions')}</span>
                </button>
              </li>
            ))}
            <li className="flex h-8 items-center px-2 text-[13px] text-ink-muted">{t('main')}</li>
          </ol>
        </div>
      )}
    </Section>
  )
}
