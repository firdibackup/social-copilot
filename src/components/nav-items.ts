import type { ComponentType } from 'react'
import {
  PiCalendarDots,
  PiCalendarDotsDuotone,
  PiChartLineUp,
  PiChartLineUpDuotone,
  PiChatsCircle,
  PiChatsCircleDuotone,
  PiFilmSlate,
  PiFilmSlateDuotone,
  PiGearSix,
  PiGearSixDuotone,
  PiImages,
  PiImagesDuotone,
  PiFire,
  PiFireDuotone,
  PiShieldCheck,
  PiShieldCheckDuotone,
  PiSlideshow,
  PiSlideshowDuotone,
  PiSwatches,
  PiSwatchesDuotone,
} from 'react-icons/pi'
import { MimoIcon } from './mimo-mascot-icon'

/** What the menus pass an icon; Phosphor icons (react-icons/pi) take these, and so does MimoIcon. */
export interface NavIconProps {
  size?: number
  strokeWidth?: number
  className?: string
  'aria-hidden'?: boolean | 'true' | 'false'
}

export type NavIcon = ComponentType<NavIconProps>

export interface NavItem {
  href: string
  labelKey: 'calendar' | 'mimo' | 'create' | 'ideas' | 'inbox' | 'analytics' | 'assets' | 'brand' | 'settings' | 'video' | 'admin'
  /** Optional compact label for the phone's six-slot bottom bar. */
  shortLabelKey?: 'mimoShort'
  /** What the page is for, under its name in the sidebar: for the two that are easily mixed up. */
  hintKey?: 'mimoHint' | 'createHint'
  /** Regular weight, for every page but the current one. */
  icon: NavIcon
  /** Duotone weight, for the current page; MimoIcon colours itself instead. */
  activeIcon?: NavIcon
  /** Under Lainnya on a phone, whose bottom bar has room for six. */
  inMore?: boolean
}

/** The app's pages, for the sidebar, the phone's bottom bar and the breadcrumb. */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/kalender', labelKey: 'calendar', icon: PiCalendarDots, activeIcon: PiCalendarDotsDuotone },
  { href: '/mimo', labelKey: 'mimo', shortLabelKey: 'mimoShort', hintKey: 'mimoHint', icon: MimoIcon },
  { href: '/buat', labelKey: 'create', hintKey: 'createHint', icon: PiSlideshow, activeIcon: PiSlideshowDuotone },
  { href: '/boost', labelKey: 'ideas', icon: PiFire, activeIcon: PiFireDuotone, inMore: true },
  { href: '/balasan', labelKey: 'inbox', icon: PiChatsCircle, activeIcon: PiChatsCircleDuotone },
  { href: '/analitik', labelKey: 'analytics', icon: PiChartLineUp, activeIcon: PiChartLineUpDuotone, inMore: true },
  { href: '/aset', labelKey: 'assets', icon: PiImages, activeIcon: PiImagesDuotone, inMore: true },
  { href: '/brand', labelKey: 'brand', icon: PiSwatches, activeIcon: PiSwatchesDuotone },
  { href: '/pengaturan', labelKey: 'settings', icon: PiGearSix, activeIcon: PiGearSixDuotone, inMore: true },
]

/** Shown only to who may use the video editor while it is new (canUseVideo), under Boost FYP: in the sidebar, and on a phone in Lainnya. */
export const VIDEO_ITEM: NavItem = { href: '/video', labelKey: 'video', icon: PiFilmSlate, activeIcon: PiFilmSlateDuotone }

/** Shown only to admins (ADMIN_EMAILS), in the sidebar under its own heading. */
export const ADMIN_ITEM: NavItem = { href: '/admin', labelKey: 'admin', icon: PiShieldCheck, activeIcon: PiShieldCheckDuotone }

/** The item's data-tour target for ProductTour: nav-kalender, nav-buat, … */
export const tourTarget = (item: NavItem) => `nav-${item.href.slice(1)}`

export const isActive = (item: NavItem, pathname: string) => pathname.startsWith(item.href)
