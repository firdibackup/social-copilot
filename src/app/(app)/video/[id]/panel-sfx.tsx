'use client'

import { LoaderCircle, Pause, Play } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { ALERT, Chips, clock, cx, FOCUS } from './controls'
import { Finder, found, useShelf, type Label } from './shelf'

/** Ready sound effects by group: heard first, then put at the playhead. */
export function SfxPanel() {
  const t = useTranslations('video')
  const { tracks, error, taking, heard, listen, take, player } = useShelf('sfx')
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const shown = found(tracks ?? [], group, query)
  return (
    <div className="space-y-3 px-4 pb-6">
      {player}
      <p className="text-xs text-ink-muted">{t('sfxPanel.hint')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {tracks === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
      {tracks && <>
        <Finder label={t('sfxPanel.search', { count: tracks.length })} value={query} onChange={setQuery} />
        <Chips label={t('sfxPanel.group')} value={query.trim() ? '' : group} options={[['all', t('musicPanel.all')], ...[...new Set(tracks.map((track) => track.label))].map((key) => [key, t(`audioPanel.labels.${key as Label}`)] as const)]} onChange={(next) => { setQuery(''); setGroup(next) }} />
        {!shown.length && <p role="status" className="text-sm text-ink-muted">{t('sfxPanel.nothing')}</p>}
      </>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-1.5">
        {shown.map((track) => {
          const on = heard === track.id
          const Icon = on ? Pause : Play
          return (
            <li key={track.id} className="flex items-center rounded-lg border border-hairline hover:border-zinc-300">
              <button type="button" disabled={!track.previewUrl} aria-label={t(on ? 'musicPanel.stop' : 'musicPanel.listen', { name: track.title })} onClick={() => listen(track.id, track.previewUrl!)}
                className={cx('flex size-10 shrink-0 items-center justify-center rounded-lg disabled:opacity-50', on ? 'text-accent-deep' : 'text-ink-muted hover:text-ink', FOCUS)}><Icon size={16} aria-hidden="true" /></button>
              <button type="button" disabled={taking !== null} aria-label={t('sfxPanel.put', { name: track.title })} title={t('sfxPanel.put', { name: track.title })} onClick={() => void take(track)}
                className={cx('flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg pr-2.5 text-left', FOCUS)}>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{track.title}</span>
                {taking === track.id ? <LoaderCircle size={15} className="shrink-0 animate-spin text-ink-muted motion-reduce:animate-none" aria-hidden="true" /> : <span className="shrink-0 text-xs text-ink-muted tabular-nums">{clock(track.durationMs, true)}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
