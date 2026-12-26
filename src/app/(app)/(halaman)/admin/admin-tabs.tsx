'use client'

import { useTranslations } from 'next-intl'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const activeTab = (href: string, pathname: string) => (href === '/admin' ? pathname === href : pathname.startsWith(href))

export function AdminTabs() {
  const t = useTranslations('admin')

  const TABS = [
  { href: '/admin', label: t('admin_tabs.overview') },
  { href: '/admin/pengguna', label: t('admin_tabs.users') },
  { href: '/admin/onboarding', label: t('admin_tabs.onboarding') },
  { href: '/admin/pembayaran', label: t('admin_tabs.payments') },
  { href: '/admin/kupon', label: t('admin_tabs.coupon') },
  { href: '/admin/email', label: t('admin_tabs.email') },
  { href: '/admin/template', label: t('admin_tabs.templates') },
  { href: '/admin/pengetahuan', label: t('admin_tabs.knowledge') },
  { href: '/admin/blog', label: t('admin_tabs.blog') },
  { href: '/admin/saluran-gambar', label: t('admin_tabs.imageChannels') },
  { href: '/admin/apify', label: t('admin_tabs.apify') },
  { href: '/admin/pengaturan', label: t('admin_tabs.settings') },
]

  const pathname = usePathname()
  return (
    // On a phone the tabs scroll sideways inside this row instead of widening the whole page.
    <nav aria-label={t('admin_tabs.adminSections')} className="flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--color-zinc-200)] [scrollbar-width:none]">
      {TABS.map((tab) => {
        const active = activeTab(tab.href, pathname)
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${active ? 'border-zinc-900 text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-900'}`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
