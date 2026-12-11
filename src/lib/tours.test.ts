import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, tourTarget } from '@/components/nav-items'
import { guideImage } from './panduan-images'
import { findTour, firstVisitTour, tourSlugs } from './tours'

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : path.endsWith('.tsx') ? [path] : []
})

describe('tours', () => {
  it('point only at elements the app marks with data-tour', () => {
    const marked = new Set(NAV_ITEMS.map(tourTarget))
    for (const file of files('src')) {
      for (const match of readFileSync(file, 'utf8').matchAll(/data-tour="([a-z-]+)"/g)) marked.add(match[1])
    }
    for (const slug of tourSlugs()) {
      for (const step of findTour(slug, 'id')!.steps) {
        if (step.target) expect(marked.has(step.target), `${slug}: ${step.target}`).toBe(true)
      }
    }
  })

  it('show only pictures that were synced, in both languages', () => {
    for (const slug of tourSlugs()) {
      for (const locale of ['id', 'en'] as const) {
        for (const step of findTour(slug, locale)!.steps) {
          if (step.image) expect(guideImage(step.image, locale), `${slug}: ${step.image}`).not.toBeNull()
        }
      }
    }
  })

  it('start a page tour on its first visit, only for pages that have one', () => {
    for (const page of ['/buat', '/mimo', '/kalender', '/analitik', '/aset', '/brand', '/balasan']) {
      expect(findTour(firstVisitTour(page), 'id')?.page, page).toBe(page)
    }
    expect(firstVisitTour('/pengaturan')).toBeNull()
    expect(firstVisitTour('toString')).toBeNull()
  })
})
