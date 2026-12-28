'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PiDotsThreeOutline } from 'react-icons/pi'
import { isActive, NAV_ITEMS, tourTarget, VIDEO_ITEM, type NavItem } from './nav-items'

const slot = (active: boolean) => `relative flex h-full w-full flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-4px] ${active ? 'text-accent-deep' : 'text-ink-muted active:text-ink'}`

/** The current page: the logo's three slides, in its gradient, along the top edge. */
const Marker = () => (
  <span aria-hidden="true" className="absolute top-0 left-1/2 flex -translate-x-1/2 items-start gap-[2px]">
    <span className="bg-signature h-[3px] w-4 rounded-b-full" />
    <span className="bg-signature h-[3px] w-2.5 rounded-b-full opacity-70" />
    <span className="bg-signature h-[3px] w-1.5 rounded-b-full opacity-45" />
  </span>
)

/** The phone's bottom bar, in place of the sidebar. Pages leave 56 px (plus the home indicator) free for it. */
export function MobileNav({ video }: {
  /** VideoMore for who may use the video editor; nothing for everyone else. */
  video?: ReactNode
}) {
  const t = useTranslations('shell')
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const more = useRef<HTMLLIElement>(null)
  const elsewhere = [...NAV_ITEMS.filter((item) => item.inMore), VIDEO_ITEM].some((item) => isActive(item, pathname))

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key !== 'Escape' : more.current?.contains(event.target as Node)) return
      setOpen(false)
      if (event instanceof KeyboardEvent) more.current?.querySelector('button')?.focus()
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    <nav
      aria-label={t('navigation')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="flex h-14">
        {NAV_ITEMS.filter((item) => !item.inMore).map((item) => {
          const active = isActive(item, pathname)
          const Icon = (active && item.activeIcon) || item.icon
          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link href={item.href} data-tour={tourTarget(item)} aria-current={active ? 'page' : undefined} className={slot(active)}>
                {active && <Marker />}
                <Icon size={21} aria-hidden="true" />
                <span className="max-w-full truncate">{t(`nav.${item.shortLabelKey ?? item.labelKey}`)}</span>
              </Link>
            </li>
          )
        })}
        <li ref={more} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false) }} className="min-w-0 flex-1">
          {/* A tour that points at Pengaturan points here on a phone: that is where it is. */}
          <button type="button" data-tour="nav-pengaturan" aria-expanded={open} aria-controls="menu-lainnya" onClick={() => setOpen(!open)} className={`${slot(elsewhere || open)} cursor-pointer`}>
            {elsewhere && <Marker />}
            <PiDotsThreeOutline size={21} aria-hidden="true" />
            <span className="max-w-full truncate">{t('nav.more')}</span>
          </button>
          {open && (
            <ul id="menu-lainnya" onClick={() => setOpen(false)} className="absolute right-2 bottom-full mb-2 w-56 animate-modal-in rounded-2xl border border-hairline bg-paper p-2 shadow-[0_16px_40px_rgba(23,24,39,0.14)]">
              {NAV_ITEMS.filter((item) => item.inMore).map((item) => (
                <MoreLink key={item.href} item={item}>{item.href === '/boost' && video}</MoreLink>
              ))}
            </ul>
          )}
        </li>
      </ul>
    </nav>
  )
}

function MoreLink({ item, children }: { item: NavItem; children?: ReactNode }) {
  const t = useTranslations('shell')
  const active = isActive(item, usePathname())
  const { icon, activeIcon = icon } = item
  const Icon = active ? activeIcon : icon
  return (
    <>
      <li>
        <Link href={item.href} aria-current={active ? 'page' : undefined}
          className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm focus-visible:outline-2 focus-visible:outline-accent ${active ? 'bg-accent-soft font-semibold text-accent-deep' : 'text-ink active:bg-lavender/60'}`}>
          <Icon size={19} aria-hidden="true" />
          {t(`nav.${item.labelKey}`)}
        </Link>
      </li>
      {children}
    </>
  )
}

/** Editor video among the rest of the phone's menu; the layout renders it only for who may use it. */
export const VideoMore = () => <MoreLink item={VIDEO_ITEM} />
