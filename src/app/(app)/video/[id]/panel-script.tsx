'use client'

import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import { VOICE_TEXT_MAX } from '@/lib/video/options'
import { cx, FIELD, PRIMARY } from './controls'
import { useEditor } from './editor-context'
import { RemakeButton, VoiceFailed } from './panel-voice'

/** Every sentence of the video in one list, and a new one at the playhead (SPEK-UI 8.1). */
export function ScriptPanel() {
  const t = useTranslations('video.audioPanel')
  const id = useId()
  const { voices } = useEditor()
  const { ids, stale, busy } = voices
  const [text, setText] = useState('')
  const [making, setMaking] = useState(false)
  const add = async () => {
    setMaking(true)
    if (await voices.add(text)) setText('')
    setMaking(false)
  }
  return (
    <div className="space-y-4 px-4 pb-6">
      <VoiceFailed />
      {stale.length > 1 && <RemakeButton ids={stale} label={t('remakeSome', { count: stale.length })} strong />}
      <ol className="space-y-4">
        {ids.map((line, index) => (
          <li key={line} className="space-y-2">
            <label htmlFor={`${id}-${line}`} className="block text-xs text-ink-muted">{t('line', { number: index + 1 })}</label>
            <textarea id={`${id}-${line}`} rows={3} maxLength={VOICE_TEXT_MAX} disabled={busy.includes(line)} value={voices.textOf(line)} onChange={(event) => voices.write(line, event.target.value)} className={cx(FIELD, 'py-2')} />
            {stale.includes(line) && <RemakeButton ids={[line]} label={t('again')} />}
          </li>
        ))}
      </ol>
      <div className={cx('space-y-2', ids.length > 0 && 'border-t border-hairline pt-4')}>
        <label htmlFor={id} className="block text-[13px] font-semibold text-ink">{t('new')}</label>
        <textarea id={id} rows={3} maxLength={VOICE_TEXT_MAX} disabled={making} value={text} onChange={(event) => setText(event.target.value)} className={cx(FIELD, 'py-2')} />
        <button type="button" disabled={making || !text.trim()} onClick={() => void add()} className={cx(PRIMARY, 'w-full')}>{t(making ? 'making' : 'make')}</button>
      </div>
    </div>
  )
}
