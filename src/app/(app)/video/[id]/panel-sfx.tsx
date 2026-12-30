'use client'

import { LoaderCircle, Pause, Play } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { ALERT, Chips, clock, cx, FOCUS } from './controls'
import { Finder, found, useShelf, type Label } from './shelf'
import { useStock } from './stock'

type Group = keyof (typeof import('../../../../../messages/id/video.json'))['stock']['groups']

/** Ready sound effects by group, with our own library's for who may use it: heard first, then put at the playhead. */
export function SfxPanel() {
  const t = useTranslations('video')
  const { open, tracks, error, taking, heard, listen, put, take, player } = useShelf('sfx')
  const { load, ...stock } = useStock()
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  useEffect(() => { if (open && stock.open) load() }, [open, stock.open, load])
  const own = stock.items?.filter((item) => item.kind === 'audio') ?? []
  // A group goes by its name, so one that both have is one group.
  const all = tracks && [
    ...tracks.map((track) => ({ ...track, label: t(`audioPanel.labels.${track.label as Label}`) })),
    ...own.map((item) => ({ ...item, creator: '', other: '', label: t(`stock.groups.${item.group as Group}`) })),
  ]
  const shown = found(all ?? [], group, query)
  const problem = error ?? stock.error
  const busy = taking ?? stock.taking
  const place = (id: string) => {
    const item = own.find((one) => one.id === id)
    if (item) return void stock.take(item, put)
    void take(tracks!.find((one) => one.id === id)!)
  }
  return (
    <div className="space-y-3 px-4 pb-6">
      {player}
      <p className="text-xs text-ink-muted">{t('sfxPanel.hint')}</p>
      {problem && <p role="alert" className={ALERT}>{t(`errors.${problem}`)}</p>}
      {tracks === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
      {all && <>
        <Finder label={t('sfxPanel.search', { count: all.length })} value={query} onChange={setQuery} />
        <Chips label={t('sfxPanel.group')} value={query.trim() ? '' : group} options={[['all', t('musicPanel.all')], ...[...new Set(all.map((track) => track.label))].map((name) => [name, name] as const)]} onChange={(next) => { setQuery(''); setGroup(next) }} />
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
              <button type="button" disabled={busy !== null} aria-label={t('sfxPanel.put', { name: track.title })} title={t('sfxPanel.put', { name: track.title })} onClick={() => place(track.id)}
                className={cx('flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg pr-2.5 text-left', FOCUS)}>
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{track.title}</span>
                {busy === track.id ? <LoaderCircle size={15} className="shrink-0 animate-spin text-ink-muted motion-reduce:animate-none" aria-hidden="true" /> : <span className="shrink-0 text-xs text-ink-muted tabular-nums">{clock(track.durationMs, true)}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
