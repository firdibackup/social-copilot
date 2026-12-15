import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, tourTarget } from '@/components/nav-items'
import { BRAND_TABS, brandTabTarget } from '@/app/(app)/(halaman)/brand/brand-tabs'
import { guideImage, tourVideo } from './panduan-images'
import { APP_TOUR_NEXT, awaited, findTour, pendingTours, skippedWith, tourForNow, tourHref, tourSlugs } from './tours'

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
})

describe('tours', () => {
  it('point only at elements the app marks with data-tour', () => {
    const marked = new Set([...NAV_ITEMS.map(tourTarget), ...BRAND_TABS.map(brandTabTarget), 'boost-tab-trends'])
    for (const file of files('src')) {
      for (const match of readFileSync(file, 'utf8').matchAll(/\b(?:data-)?tour="([a-z-]+)"/g)) marked.add(match[1])
    }
    for (const slug of tourSlugs()) {
      for (const step of findTour(slug, 'id')!.steps) {
        if (step.target) expect(marked.has(step.target), `${slug}: ${step.target}`).toBe(true)
        if (step.reveal) expect(marked.has(step.reveal), `${slug}: ${step.reveal}`).toBe(true)
        if (step.fallback) expect(marked.has(step.fallback), `${slug}: ${step.fallback}`).toBe(true)
      }
    }
  })

  it('lead from the app tour to connecting Instagram, on Pengaturan', () => {
    expect(tourHref(APP_TOUR_NEXT)).toBe('/pengaturan?tur=hubungkan-instagram')
    expect(findTour(APP_TOUR_NEXT, 'id')!.steps.some((step) => step.target === 'ig-hubungkan')).toBe(true)
  })

  it('show only pictures that were synced, in both languages', () => {
    for (const slug of tourSlugs()) {
      for (const locale of ['id', 'en'] as const) {
        for (const step of findTour(slug, locale)!.steps) {
          if (step.image) expect(guideImage(step.image, locale), `${slug}: ${step.image}`).not.toBeNull()
          if (step.video) {
            const video = tourVideo(step.video, locale)
            expect(video, `${slug}: ${step.video}`).not.toBeNull()
            for (const file of [video!.webm, video!.mp4, video!.poster]) expect(existsSync(`public${file}`), file).toBe(true)
          }
        }
      }
    }
  })

  const unseen = () => false
  const nothing = () => false

  it('start by themselves on every page that has one, each until it was seen', () => {
    for (const page of ['/buat', '/boost', '/mimo', '/kalender', '/analitik', '/aset', '/brand', '/balasan']) {
      const pending = pendingTours(page, unseen)
      expect(pending.length, page).toBeGreaterThan(0)
      // Its own page, or a view of it (Buat's composer, /buat?baru=1).
      for (const slug of pending) expect(findTour(slug, 'id')?.page.split('?')[0], slug).toBe(page)
      expect(pendingTours(page, () => true), page).toEqual([])
    }
    expect(pendingTours('/pengaturan', unseen)).toEqual([])
    expect(pendingTours('toString', unseen)).toEqual([])
  })

  it('show the Buat tour that fits what is open', () => {
    const pending = pendingTours('/buat', unseen)
    const now = (search: string, ...shown: string[]) => tourForNow(pending, search, (target) => shown.includes(target))
    expect(now('')).toBe('buat-carousel')
    expect(now('?baru=1')).toBe('buat-carousel')
    // Threads has its own editor, and an idea or a post being made is not an empty composer.
    expect(now('?baru=1&platform=threads')).toBeNull()
    expect(now('?ide=1')).toBeNull()
    expect(now('?ide=1', 'boost-berita')).toBe('boost-di-buat')
    expect(now('?id=1')).toBeNull()
    // An older post that is opened is left alone; the one just made gets its tour once its slides are there.
    expect(now('?id=1', 'edit-desain')).toBeNull()
    expect(awaited(pending)).toEqual(['sedang-dibuat'])
    const made = new Set(['sedang-dibuat'])
    expect(tourForNow(pending, '?id=1', nothing, made)).toBeNull()
    expect(tourForNow(pending, '?id=1', (target) => target === 'edit-desain', made)).toBe('hasil-carousel')
    expect(tourForNow(pendingTours('/boost', unseen), '', nothing)).toBe('kenali-boost')
  })

  it('leave the newest tours when another one is skipped, and each other when one of them is', () => {
    const newest = ['buat-carousel', 'boost-di-buat', 'hasil-carousel', 'kenali-boost']
    const skipped = skippedWith('kenali-layar-utama')
    expect(skipped).toContain('kenali-brand')
    for (const slug of newest) {
      expect(skipped, slug).not.toContain(slug)
      expect(skippedWith(slug)).toEqual([slug])
    }
  })

  it('keep older links to the Buat tour working', () => {
    expect(tourHref('buat-carousel')).toBe('/buat?baru=1&tur=buat-carousel')
    expect(findTour('buat-konten', 'id')?.slug).toBe('buat-carousel')
  })

  it('starts the Aset and Analitik articles on their page tours', () => {
    expect(tourHref('kelola-foto-di-aset')).toBe('/aset?tur=kenali-aset')
    expect(tourHref('baca-analitik-instagram')).toBe('/analitik?tur=kenali-analitik')
    expect(tourHref('tidak-ada')).toBeNull()
  })
})
