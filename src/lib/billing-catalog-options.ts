import { createTranslator } from 'use-intl/core'
import type { Locale } from '@/i18n/locale-config'
import idMessages from '../../messages/id/billing.json'
import enMessages from '../../messages/en/billing.json'
import { contentCost, formatRupiah, TASK_CREDITS, type Plan } from './billing-options'

export interface CatalogPlan extends Plan {
  id: string
  active: boolean
  description: string
  chatDaily: number
  researchDaily: number
  prioritySupport: boolean
  earlyAccess: boolean
  /** Storage per user in MB over the media and brand buckets; a full one only blocks new files. Never shown to users. */
  storageMb: number
  /** Exports of the video editor in 24 hours. */
  videoDaily: number
  /** Shown with a Gabung daftar tunggu button instead of being sold; only meaningful while not active. */
  waitlist?: boolean
}
export interface BillingCatalog {
  plans: CatalogPlan[]
  durations: { months: number; discount: number }[]
  rates: typeof TASK_CREDITS & { image: number }
  supportUrl: string
  supportHours: string
}
export const DEFAULT_CATALOG: BillingCatalog = {
  plans: [
    { id: 'pro', name: 'Pro', priceIdr: 139_000, days: 30, credits: 7_100, active: true,
      description: 'Untuk rutin membuat dan menjadwalkan konten.', chatDaily: 100, researchDaily: 5,
      prioritySupport: false, earlyAccess: false, storageMb: 1000, videoDaily: 10 },
    { id: 'max', name: 'Max', priceIdr: 349_000, days: 30, credits: 12_500, active: true,
      description: 'Lebih banyak ruang untuk produksi dan riset konten.', chatDaily: 200, researchDaily: 10,
      prioritySupport: true, earlyAccess: true, storageMb: 2000, videoDaily: 20 },
  ],
  durations: [{ months: 1, discount: 0 }, { months: 3, discount: 5 }, { months: 6, discount: 11 }, { months: 12, discount: 17 }],
  rates: { ...TASK_CREDITS, image: 20 }, supportUrl: '', supportHours: '',
}
/** Storage in MB for a plan saved before plans had their own (owner, 2026-12-26); before that every user had 250 MB. */
const DEFAULT_STORAGE_MB: Record<string, number> = { lite: 500, pro: 1000, max: 2000 }
export const defaultStorageMb = (planId: string) => DEFAULT_STORAGE_MB[planId] ?? 1000

/**
 * A paid period's storage in MB: its plan as the catalog has it now, so an admin's change applies to current
 * subscribers too; else what was bought; else, for a free period an admin gave without a plan, the largest plan's.
 */
export function periodStorageMb(catalog: BillingCatalog, plan: { id?: string; storageMb?: number } | undefined): number {
  const current = plan?.id ? catalog.plans.find((candidate) => candidate.id === plan.id) : undefined
  if (current) return current.storageMb
  if (typeof plan?.storageMb === 'number') return plan.storageMb
  if (plan?.id) return defaultStorageMb(plan.id)
  return Math.max(...catalog.plans.map((candidate) => candidate.storageMb))
}

/** Video exports a day for a plan saved before plans had their own (owner, 2026-12-29). */
const DEFAULT_VIDEO_DAILY: Record<string, number> = { lite: 5, pro: 10, max: 20 }
const defaultVideoDaily = (planId: string) => DEFAULT_VIDEO_DAILY[planId] ?? 10

/** A paid period's video exports in 24 hours, found the way periodStorageMb finds its storage. */
export function periodVideoDaily(catalog: BillingCatalog, plan: { id?: string } | undefined): number {
  const current = plan?.id ? catalog.plans.find((candidate) => candidate.id === plan.id) : undefined
  if (current) return current.videoDaily
  return plan?.id ? defaultVideoDaily(plan.id) : Math.max(...catalog.plans.map((candidate) => candidate.videoDaily))
}

/** What /langganan and the landing page list: plans on sale, then waitlist-only plans. */
export const shownPlans = (catalog: BillingCatalog) => catalog.plans.filter((plan) => plan.active || plan.waitlist)

/** The lines of a plan card's feature list; each has a text in landing.pricing.features and billing.subscribe.features. */
export type PlanFeature = 'chatbot' | 'creation' | 'calendar' | 'video' | 'accounts' | 'analytics' | 'allPro' | 'dm' | 'support' | 'earlyAccess'

/**
 * What a plan's card lists, the same on the homepage's "Pilih paket" and on /langganan: every plan has DM and Auto DM,
 * Max stands on Pro's list, then the plan's own extras.
 */
export function planFeatures(plan: CatalogPlan): PlanFeature[] {
  return [
    ...(plan.id === 'max' ? ['allPro'] as const : ['chatbot', 'creation', 'calendar'] as const),
    // Its text names the plan's exports a day, so Max says its own instead of leaving it to Pro's list.
    ...(plan.videoDaily > 0 ? ['video'] as const : []),
    ...(plan.id === 'max' ? [] : ['accounts', 'dm', 'analytics'] as const),
    ...(plan.prioritySupport ? ['support'] as const : []),
    ...(plan.earlyAccess ? ['earlyAccess'] as const : []),
  ]
}

/**
 * 'pro' or 'max' while the plan still carries its default description: the cards then show a localized line that
 * states its monthly posts instead. Null for copy the admin wrote, which is shown as written.
 */
export function defaultDescription(plan: CatalogPlan): 'pro' | 'max' | null {
  if (plan.id !== 'pro' && plan.id !== 'max') return null
  const standard = DEFAULT_CATALOG.plans.find((item) => item.id === plan.id)
  return standard?.description === plan.description && estimatedPosts(plan.credits) > 0 ? plan.id : null
}

/** How many times Pro's quota the plan has, when that is a whole number above 1 ("Kuota AI 5x lebih banyak"). */
export function quotaMultiple(catalog: BillingCatalog, plan: CatalogPlan): number | null {
  const pro = catalog.plans.find((item) => item.id === 'pro')
  if (!pro || plan.id === pro.id || plan.credits <= pro.credits) return null
  const multiple = plan.credits / pro.credits
  return Number.isInteger(multiple) ? multiple : null
}

/** Mayar rejects payment amounts below Rp 1.000. */
export const MIN_PRICE_IDR = 1_000
/** Monthly post count shown instead of raw credits: what a 5-slide carousel really costs (103 credits by default). */
export const estimatedPosts = (credits: number) => Math.floor(credits / contentCost(5))

export interface PurchaseSnapshot {
  version: number
  plan: CatalogPlan
  months: number
  discount: number
  total: number
  /** Set when a coupon was applied: `total` is then after the coupon, `couponDiscount` what it took off. */
  coupon?: { id: string; code: string; percent: number }
  couponDiscount?: number
}
export function quotePurchase(catalog: BillingCatalog, version: number, planId: string, months: number, locale: Locale = 'id'): PurchaseSnapshot {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'catalogErrors' })
  const plan = catalog.plans.find((plan) => plan.id === planId && plan.active)
  const duration = catalog.durations.find((duration) => duration.months === months)
  if (!plan || !duration) throw new Error(t('message1'))
  return { version, plan: { ...plan }, months, discount: duration.discount,
    total: Math.round(plan.priceIdr * months * (100 - duration.discount) / 100) }
}
/** Anchor every cycle to the original date: Jan 31 → Feb 28 → Mar 31. */
export function addBillingMonths(start: Date, months: number): Date {
  const result = new Date(start)
  const day = result.getUTCDate()
  result.setUTCDate(1)
  result.setUTCMonth(result.getUTCMonth() + months)
  const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate()
  result.setUTCDate(Math.min(day, last))
  return result
}
export function billingCycle(start: Date, end: Date, now: Date): { start: Date; end: Date } {
  let month = Math.max(0, (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + now.getUTCMonth() - start.getUTCMonth())
  if (addBillingMonths(start, month) > now) month--
  return { start: addBillingMonths(start, month), end: new Date(Math.min(end.getTime(), addBillingMonths(start, month + 1).getTime())) }
}
/**
 * Save-time only: a large discount on a cheap plan can push the paid total below what Mayar accepts.
 * Not part of parsing, so a catalog saved before this rule still loads.
 */
export function assertPayableTotals(catalog: BillingCatalog, locale: Locale = 'id'): void {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'catalogErrors' })
  for (const plan of catalog.plans) {
    if (!plan.active) continue
    for (const duration of catalog.durations) {
      if (Math.round(plan.priceIdr * duration.months * (100 - duration.discount) / 100) < MIN_PRICE_IDR) {
        throw new Error(t('total', { name: plan.name, months: duration.months, discount: duration.discount, amount: formatRupiah(MIN_PRICE_IDR, locale) }))
      }
    }
  }
}
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const integer = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
const shortText = (value: unknown, max: number) => typeof value === 'string' && value.length <= max

export function parseBillingCatalog(value: unknown, locale: Locale = 'id'): BillingCatalog {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'catalogErrors' })
  if (!object(value) || !Array.isArray(value.plans) || !value.plans.length || value.plans.length > 20) throw new Error(t('message2'))
  const ids = new Set<string>()
  for (const plan of value.plans) {
    if (object(plan) && typeof plan.priceIdr === 'number' && plan.priceIdr < MIN_PRICE_IDR) {
      throw new Error(t('price', { name: String(plan.name || plan.id), amount: formatRupiah(MIN_PRICE_IDR, locale) }))
    }
    if (!object(plan) || typeof plan.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(plan.id) || ids.has(plan.id)
      || !shortText(plan.name, 80) || !String(plan.name).trim() || !shortText(plan.description, 250)
      || !integer(plan.priceIdr, MIN_PRICE_IDR, 100_000_000) || !integer(plan.credits, 1, 1_000_000)
      || plan.days !== 30 || !integer(plan.chatDaily, 0, 100_000) || !integer(plan.researchDaily, 0, 10_000)
      || typeof plan.active !== 'boolean' || typeof plan.prioritySupport !== 'boolean' || typeof plan.earlyAccess !== 'boolean'
      || (plan.waitlist !== undefined && typeof plan.waitlist !== 'boolean')
      || (plan.storageMb !== undefined && !integer(plan.storageMb, 1, 1_000_000))
      || (plan.videoDaily !== undefined && !integer(plan.videoDaily, 0, 1000))) {
      throw new Error(t('message3'))
    }
    ids.add(plan.id)
  }
  if (!Array.isArray(value.durations) || !value.durations.length || value.durations.length > 12) throw new Error(t('message4'))
  const months = new Set<number>()
  for (const duration of value.durations) {
    if (!object(duration) || !integer(duration.months, 1, 12) || !integer(duration.discount, 0, 90) || months.has(duration.months as number)) throw new Error(t('message5'))
    months.add(duration.months as number)
  }
  if (!object(value.rates)) throw new Error(t('message6'))
  // A task added after the catalog was saved takes its default rate until an admin sets one.
  const rates: Record<string, unknown> = { ...DEFAULT_CATALOG.rates, ...value.rates }
  if (Object.keys(DEFAULT_CATALOG.rates).some((key) => !integer(rates[key], 0, 10_000))) throw new Error(t('message6'))
  if (rates.content_slide !== 0 || rates.template_analysis !== 0) throw new Error(t('message7'))
  if (!shortText(value.supportHours, 200) || !shortText(value.supportUrl, 500)) throw new Error(t('message8'))
  if (value.supportUrl) {
    let url: URL
    try { url = new URL(String(value.supportUrl)) } catch { throw new Error(t('message9')) }
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error(t('message9'))
  }
  const plans = (value.plans as Record<string, unknown>[]).map((plan) => ({
    ...plan, storageMb: plan.storageMb ?? defaultStorageMb(plan.id as string), videoDaily: plan.videoDaily ?? defaultVideoDaily(plan.id as string),
  }))
  return { ...value, plans, rates } as unknown as BillingCatalog
}
