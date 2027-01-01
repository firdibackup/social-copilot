'use client'

import { Bookmark, FolderOpen, Ungroup } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId } from 'react'
import type { Clip, Component, Overlay, TextItem } from '@/lib/video/doc'
import { MAX_SPEED, MIN_SPEED, setSpeed } from '@/lib/video/engine/edit'
import { withComponent } from '@/lib/video/engine/components'
import { DOC_LIMITS } from '@/lib/video/validate'
import { cx, FIELD, percent, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { Dial, endGesture, gestureTag, Section } from './inspector-parts'
import { useCommands } from './timeline-commands'

const NAME_MAX = 60

/** What makes a component one thing: its name, its words, its speed and sound, and the ways into it. */
export function ComponentFields({ item, media }: { item: Clip | Overlay; media: Component }) {
  const { edit, openComponent, locked } = useEditor()
  const commands = useCommands()
  const t = useTranslations('video')
  const id = useId()
  const set = (change: (old: Component) => Component, tag: string) => edit((now) => withComponent(now, item.id, change), `${item.id}:${tag}`)
  const write = (one: TextItem, text: string) => set((old) => ({ ...old, texts: old.texts.map((old) => (old.id === one.id ? { ...old, text } : old)) }), gestureTag(one.id))
  const words = media.texts.filter((one) => !one.icon)
  return (
    <>
      <Section title={t('komponen.title')}>
        <label htmlFor={id} className="block text-xs text-ink-muted">{t('komponen.name')}</label>
        <input id={id} value={media.name} maxLength={NAME_MAX} onChange={(event) => set((old) => ({ ...old, name: event.target.value }), gestureTag('name'))} onBlur={endGesture} className={cx(FIELD, 'h-9')} />
        <button type="button" disabled={locked} onClick={() => openComponent(item.id)} className={cx(SECONDARY, 'h-9 w-full')}><FolderOpen size={16} aria-hidden="true" />{t('komponen.open')}</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={locked} onClick={() => commands.takeApart(item.id)} className={cx(SECONDARY, 'h-9')}><Ungroup size={16} aria-hidden="true" />{t('komponen.apart')}</button>
          <button type="button" disabled={locked} onClick={() => void commands.keep(item.id)} className={cx(SECONDARY, 'h-9')}><Bookmark size={16} aria-hidden="true" />{t('komponen.keep')}</button>
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">{t('komponen.openHint')}</p>
      </Section>
      {words.length > 0 && (
        <Section title={t('komponen.words')}>
          {words.map((one, index) => (
            <textarea key={one.id} rows={one.text.length > 32 || one.text.includes('\n') ? 2 : 1} aria-label={t('komponen.word', { number: index + 1 })} maxLength={DOC_LIMITS.text} value={one.text} onChange={(event) => write(one, event.target.value)} onBlur={endGesture} className={cx(FIELD, 'py-1.5')} />
          ))}
        </Section>
      )}
      <Section title={t('komponen.play')}>
        <Dial label={t('inspector.speed')} min={MIN_SPEED} max={MAX_SPEED} step={0.05} value={media.speed} show={`${media.speed.toFixed(2)}×`} reset={1} tag="speed" onChange={(speed, tag) => edit((now) => setSpeed(now, item.id, speed), `${item.id}:${tag}`)} />
        <Dial label={t('kanvas.panel.loudness')} min={0} max={2} step={0.05} value={media.volume} show={media.volume ? percent(media.volume) : t('kanvas.panel.muted')} reset={1} tag="volume" onChange={(volume, tag) => set((old) => ({ ...old, volume }), tag)} />
      </Section>
    </>
  )
}
