'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { PiCaretRight, PiHouse } from 'react-icons/pi'
import { ADMIN_ITEM, isActive, NAV_ITEMS, VIDEO_ITEM } from './nav-items'

/** Home › the current page, at the top of the main card. A phone has room for the home icon only; its bottom bar marks the page. */
export function Breadcrumb() {
  const t = useTranslations('shell')
  const pathname = usePathname()
  const page = [...NAV_ITEMS, VIDEO_ITEM, ADMIN_ITEM].find((item) => isActive(item, pathname))

  return (
    <nav aria-label={t('breadcrumb')} className="flex min-w-0 items-center gap-2 text-sm">
      <Link href="/kalender" aria-label={t('home')} className="-m-2 grid size-10 shrink-0 place-items-center max-[359px]:hidden rounded-lg text-ink-muted transition-colors duration-150 hover:bg-zinc-100 hover:text-ink">
        <PiHouse size={18} aria-hidden="true" />
      </Link>
      {page && (
        <>
          <PiCaretRight size={13} className="hidden shrink-0 text-ink-soft sm:block" aria-hidden="true" />
          <span aria-current="page" className="hidden truncate font-semibold text-ink sm:block">
            {t(`nav.${page.labelKey}`)}
          </span>
        </>
      )}
    </nav>
  )
}
