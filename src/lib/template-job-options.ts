import { templateSet } from '@/content/templates'
import type { ScriptSlide } from './script-options'

/** What Buat in Template mode asks the worker for (content_jobs.payload.template). */
export interface TemplateJobRequest {
  slug: string
  /** "Pakai warna asli template": the template's own colours instead of the brand's. */
  original: boolean
  /** Photo slots no Aset photo fits are drawn by AI (paid per photo); off leaves them empty. */
  aiPhotos: boolean
}

export function parseTemplateRequest(value: unknown): TemplateJobRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { slug, original, aiPhotos } = value as Record<string, unknown>
  if (typeof slug !== 'string' || !templateSet(slug) || typeof original !== 'boolean' || typeof aiPhotos !== 'boolean') return null
  return { slug, original, aiPhotos }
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
