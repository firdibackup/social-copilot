'use client'

import { Search, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { searchGuide, type GuideSearchEntry } from '@/lib/guide'

/**
 * The guide's search: a button (compact in the header, large on the home page) that opens a dialog searching every
 * article as you type. ⌘K / Ctrl+K opens it from anywhere on the guide; the header's instance owns the shortcut.
 */
export function GuideSearch({ index, variant, shortcut = false }: { index: GuideSearchEntry[]; variant: 'header' | 'hero'; shortcut?: boolean }) {
  const t = useTranslations('guide.search')
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => searchGuide(index, query), [index, query])

  function open() {
    setQuery('')
    setActive(0)
    dialog.current?.showModal()
    input.current?.focus()
  }

  useEffect(() => {
    if (!shortcut) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shortcut])

  function go(entry: GuideSearchEntry | undefined) {
    if (!entry) return
    dialog.current?.close()
    router.push(entry.href)
  }

  const trigger = variant === 'hero'
    ? 'flex h-14 w-full max-w-2xl items-center gap-3 rounded-2xl border border-hairline bg-white px-4 text-left text-[15px] text-ink-soft shadow-[0_10px_30px_-18px_rgb(43_33_160/0.35)] transition-colors hover:border-accent/40'
    : 'flex h-10 w-full items-center gap-2 rounded-xl border border-hairline bg-zinc-50 px-3 text-left text-sm text-ink-soft transition-colors hover:border-accent/40 hover:bg-white'

  return (
    <>
      <button type="button" onClick={open} className={`${trigger} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
        <Search size={variant === 'hero' ? 18 : 16} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{variant === 'hero' ? t('placeholder') : t('button')}</span>
        <kbd className="hidden shrink-0 rounded-md border border-hairline bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink-muted sm:inline">⌘K</kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label={t('label')}
        className="mx-auto mt-[12vh] w-[min(40rem,calc(100%-1.5rem))] rounded-2xl bg-transparent p-0 text-ink backdrop:bg-[rgba(20,21,31,0.4)] backdrop:backdrop-blur-[3px]"
        onClick={(event) => { if (event.target === dialog.current) dialog.current?.close() }}
      >
        <div className="overflow-hidden rounded-2xl border border-hairline bg-white shadow-[0_24px_60px_-12px_rgb(20_21_31/0.3)]">
          <div className="flex items-center gap-3 border-b border-hairline px-4">
            <Search size={18} aria-hidden="true" className="shrink-0 text-ink-soft" />
            <input
              ref={input}
              type="search"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
              aria-label={t('label')}
              placeholder={t('placeholder')}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setActive(0) }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)) }
                if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
                if (event.key === 'Enter') { event.preventDefault(); go(results[active]) }
              }}
              className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-soft [&::-webkit-search-cancel-button]:hidden"
            />
            <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {query.trim() !== '' && (
            results.length === 0
              ? <p role="status" className="px-5 py-8 text-center text-sm text-ink-muted">{t('noResults', { query: query.trim() })}</p>
              : (
                <ul id={listId} role="listbox" aria-label={t('label')} className="max-h-[60vh] overflow-y-auto p-2">
                  {results.map((entry, index) => (
                    <li key={entry.href} id={`${listId}-${index}`} role="option" aria-selected={index === active}>
                      <Link
                        href={entry.href}
                        onClick={() => dialog.current?.close()}
                        onMouseEnter={() => setActive(index)}
                        className={`block rounded-xl px-3 py-2.5 ${index === active ? 'bg-lavender/70' : 'hover:bg-zinc-50'}`}
                      >
                        <span className="block text-[11px] font-semibold tracking-wide text-accent uppercase">{entry.collection}</span>
                        <span className="block font-semibold text-ink">{entry.title}</span>
                        <span className="mt-0.5 line-clamp-1 block text-sm text-ink-muted">{entry.summary}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
          )}
          <p className="hidden border-t border-hairline px-4 py-2 text-[11px] text-ink-soft sm:block">{t('hint')}</p>
        </div>
      </dialog>
    </>
  )
}
