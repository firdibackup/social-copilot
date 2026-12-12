import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, tourTarget } from '@/components/nav-items'
import { BRAND_TABS, brandTabTarget } from '@/app/(app)/(halaman)/brand/brand-tabs'
import { guideImage, tourVideo } from './panduan-images'
import { APP_TOUR_NEXT, findTour, firstVisitTour, tourHref, tourSlugs } from './tours'

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
})

describe('tours', () => {
  it('point only at elements the app marks with data-tour', () => {
    const marked = new Set([...NAV_ITEMS.map(tourTarget), ...BRAND_TABS.map(brandTabTarget)])
    for (const file of files('src')) {
      for (const match of readFileSync(file, 'utf8').matchAll(/data-tour="([a-z-]+)"/g)) marked.add(match[1])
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

  it('start a page tour on its first visit, only for pages that have one', () => {
    for (const page of ['/buat', '/mimo', '/kalender', '/analitik', '/aset', '/brand', '/balasan']) {
      // Its own page, or a view of it (Buat's composer, /buat?baru=1).
      expect(findTour(firstVisitTour(page), 'id')?.page.split('?')[0], page).toBe(page)
    }
    expect(tourHref('buat-konten')).toBe('/buat?baru=1&tur=buat-konten')
    expect(firstVisitTour('/pengaturan')).toBeNull()
    expect(firstVisitTour('toString')).toBeNull()
  })

  it('starts the Aset and Analitik articles on their page tours', () => {
    expect(tourHref('kelola-foto-di-aset')).toBe('/aset?tur=kenali-aset')
    expect(tourHref('baca-analitik-instagram')).toBe('/analitik?tur=kenali-analitik')
    expect(tourHref('tidak-ada')).toBeNull()
  })
})
