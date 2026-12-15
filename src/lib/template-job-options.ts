import { templateSet } from '@/content/templates'
import type { ScriptSlide } from './script-options'

/** What Buat in Template mode asks the worker for (content_jobs.payload.template). */
export interface TemplateJobRequest {
  slug: string
  /** "Pakai warna asli template": the template's own colours instead of the brand's. */
  original: boolean
  /** Photo slots no Aset photo fits are drawn by AI (paid per photo); off leaves them empty. */
  aiPhotos: boolean
  /** For the analytics only: "Biar AI pilih" or the owner's own choice, and the credits Buat showed. */
  pickedBy?: 'ai' | 'user'
  creditsShown?: number
}

export function parseTemplateRequest(value: unknown): TemplateJobRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { slug, original, aiPhotos, pickedBy, creditsShown } = value as Record<string, unknown>
  if (typeof slug !== 'string' || !templateSet(slug) || typeof original !== 'boolean' || typeof aiPhotos !== 'boolean') return null
  return {
    slug, original, aiPhotos,
    ...(pickedBy === 'ai' || pickedBy === 'user' ? { pickedBy } : {}),
    ...(Number.isSafeInteger(creditsShown) && (creditsShown as number) >= 0 ? { creditsShown: creditsShown as number } : {}),
  }
}

/** The picture for one photo slot: a realistic photo of what the slide is about, never text, faces or news. */
export function slotPhotoPrompt(topic: string, slide: Pick<ScriptSlide, 'title' | 'body'>): string {
  const subject = [slide.title, slide.body].map(part => part.trim()).filter(Boolean).join('. ')
  return [
    'A realistic, high-quality photograph for one slide of an Instagram carousel.',
    `What the slide says: ${subject || topic}.`,
    `What the carousel is about: ${topic}.`,
    'Show objects, products, food, places or hands at work that fit it, as a professional photographer would.',
    'No text, letters, numbers, logos, watermarks or screens with writing. No recognisable faces, no public figures, no real news events.',
    'Natural light, clean composition, room around the subject.',
  ].join('\n')
}

/**
 * A Boost FYP slide's picture: a neutral illustration of the subject, never of the event itself. A news carousel
 * must not show made-up people or scenes that pass for what happened (CEO decision of 15 Dec 2026); the slide says
 * "Ilustrasi AI" on it.
 */
export function boostIllustrationPrompt(topic: string, slide: Pick<ScriptSlide, 'title' | 'body'>): string {
  const subject = [slide.title, slide.body].map(part => part.trim()).filter(Boolean).join('. ')
  return [
    'A clean, neutral editorial illustration for one slide of an Instagram carousel about a news topic.',
    `What the slide says: ${subject || topic}.`,
    `The topic: ${topic}.`,
    'Show the general subject through objects, symbols, places or abstract shapes (for example a phone, a chart, a shop shelf, a city skyline).',
    'No people, no faces, no hands, no crowds, no public figures. Do not depict or recreate the news event, an accident, a disaster or a crime.',
    'No text, letters, numbers, logos, flags of real organisations or watermarks.',
    'Flat or soft 3D illustration style, calm colours, plenty of empty space.',
  ].join('\n')
}
