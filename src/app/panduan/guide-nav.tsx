'use client'

import { Home, Menu, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'

export interface GuideNavCollection {
  id: string
  title: string
  articles: { href: string; title: string }[]
}

/** The collections tree: a sidebar from md up, a menu sheet on a phone. The current collection is open. */
export function GuideNav({ collections }: { collections: GuideNavCollection[] }) {
  const t = useTranslations('guide')
  const pathname = usePathname()
  const sheet = useRef<HTMLDialogElement>(null)

  // A link in the sheet leads to another page: close it there.
  useEffect(() => { sheet.current?.close() }, [pathname])

  const tree = (
    <nav aria-label={t('nav.label')} className="space-y-0.5 text-[14.5px]">
      <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.12em] text-ink-soft uppercase">{t('nav.collections')}</p>
      <Link href="/panduan" aria-current={pathname === '/panduan' ? 'page' : undefined}
        className={`flex min-h-10 items-center gap-2.5 rounded-xl px-3 ${pathname === '/panduan' ? 'bg-lavender font-semibold text-accent-deep' : 'text-ink hover:bg-zinc-50'}`}>
        <Home size={15} aria-hidden="true" /> {t('nav.home')}
      </Link>
      {collections.map((collection, index) => {
        const base = `/panduan/${collection.id}`
        const open = pathname === base || pathname.startsWith(`${base}/`)
        return (
          <div key={collection.id}>
            <Link href={base} aria-current={pathname === base ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-2.5 rounded-xl px-3 ${open ? 'bg-lavender font-semibold text-accent-deep' : 'text-ink hover:bg-zinc-50'}`}>
              <span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-md text-[11px] tabular-nums ${open ? 'bg-white text-accent' : 'border border-hairline text-ink-muted'}`}>{index + 1}</span>
              <span className="min-w-0">{collection.title}</span>
            </Link>
            {open && (
              <ul className="my-1 ml-[21px] space-y-0.5 border-l border-hairline pl-2">
                {collection.articles.map((article) => {
                  const current = pathname === article.href
                  return (
                    <li key={article.href}>
                      <Link href={article.href} aria-current={current ? 'page' : undefined}
                        className={`-ml-[9px] block border-l-2 py-1.5 pr-2 pl-3 text-[13.5px] leading-snug ${current ? 'border-accent font-semibold text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>
                        {article.title}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </nav>
  )

  return (
    <>
      <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-[272px] shrink-0 overflow-y-auto border-r border-hairline px-3 py-6 md:block">{tree}</aside>
      <button type="button" onClick={() => sheet.current?.showModal()}
        className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgb(20_21_31/0.6)] md:hidden">
        <Menu size={17} aria-hidden="true" /> {t('header.menu')}
      </button>
      <dialog ref={sheet} aria-label={t('header.menu')}
        onClick={(event) => { if (event.target === sheet.current) sheet.current?.close() }}
        className="mt-auto mb-0 max-h-[85dvh] w-full max-w-none rounded-t-3xl bg-white p-0 text-ink backdrop:bg-[rgba(20,21,31,0.4)] md:hidden">
        <div className="sticky top-0 flex justify-end bg-white px-3 pt-3">
          <button type="button" aria-label={t('header.closeMenu')} onClick={() => sheet.current?.close()}
            className="inline-flex size-10 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="px-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">{tree}</div>
      </dialog>
    </>
  )
}
