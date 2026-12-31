'use client'

import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { around, hasLayer } from '@/lib/video/engine/layers'
import { cx, FOCUS, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { Section } from './inspector-parts'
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
      <div className="grid grid-cols-2 gap-2">
        {SHIFTS.map(([where]) => {
          const Icon = ICON[where]
          return <button key={where} type="button" disabled={locked} onClick={() => order(where)} className={cx(SECONDARY, 'h-9 gap-1.5 px-2 text-[13px]')}><Icon size={15} className="shrink-0" aria-hidden="true" />{t(where)}</button>
        })}
      </div>
      {near.length > 1 && (
        <div>
          <p className="mb-1.5 text-xs text-ink-muted">{t('listHint')}</p>
          <ol className="max-h-52 overflow-y-auto rounded-lg border border-hairline p-1">
            {near.map((layer) => (
              <li key={layer.id}>
                <button type="button" aria-current={layer.id === id} onClick={() => select(layer.id)}
                  className={cx('block h-8 w-full truncate rounded-md px-2 text-left text-[13px]', layer.id === id ? 'bg-accent-soft font-semibold text-accent-deep' : 'text-ink hover:bg-zinc-100', FOCUS)}>
                  {layer.kind === 'overlay' ? nameOf(layer.item) : layer.item?.text ?? tl('captions')}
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
