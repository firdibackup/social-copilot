'use client'

import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cx, FOCUS } from './controls'
import { useEditor } from './editor-context'

/** Where the editor is while a component is open, and the way back out. */
export function ComponentBar({ className }: { className?: string }) {
  const { path, closeComponent } = useEditor()
  const t = useTranslations('video.komponen')
  if (!path.length) return null
  const step = 'min-h-8 truncate rounded px-1.5 text-[13px] font-medium'
  return (
    <nav aria-label={t('where')} className={cx('flex shrink-0 items-center gap-1 border-b border-hairline bg-accent-soft px-2 py-1 text-accent-deep', className)}>
      <button type="button" onClick={() => closeComponent()} title={t('done')} data-keys="Esc" className={cx('flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-[13px] font-semibold text-white', FOCUS)}><ArrowLeft size={15} aria-hidden="true" />{t('done')}</button>
      <button type="button" onClick={() => closeComponent(0)} className={cx(step, 'ml-1 shrink-0 hover:underline', FOCUS)}>{t('whole')}</button>
      {path.map(({ id, name }, index) => (
        <span key={id} className="flex min-w-0 items-center gap-1">
          <ChevronRight size={14} className="shrink-0" aria-hidden="true" />
          {index === path.length - 1
            ? <span aria-current="location" className={cx(step, 'flex items-center font-semibold')}><span className="truncate">{name}</span></span>
            : <button type="button" onClick={() => closeComponent(index + 1)} className={cx(step, 'hover:underline', FOCUS)}>{name}</button>}
        </span>
      ))}
    </nav>
  )
}
