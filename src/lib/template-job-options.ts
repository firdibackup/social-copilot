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

/** How a photo slot is drawn: the size the image model is asked for, and where its main object goes. */
export type SlotShape = 'wide' | 'square' | 'tall'
export const slotShape = (width: number, height: number): SlotShape => {
  const ratio = width / Math.max(1, height)
  return ratio > 1.25 ? 'wide' : ratio > 0.9 ? 'square' : 'tall'
}

const COMPOSITION: Record<SlotShape, string> = {
  wide: 'Wide frame. The main object sits in the centre, large but fully inside the frame with a margin around it; the bottom tenth is only plain ground.',
  square: 'Square frame. The main object sits in the centre, large but fully inside the frame with a margin around it.',
  tall: 'Tall frame. The main object is large and sits fully in the upper half; the lower part continues as simple, darker ground, because a text card covers it.',
}

/**
 * A Boost FYP slide's picture: `visual` is the object or scene the script's writer chose for this slide, `palette` the
 * colours all slides of the carousel share. Never the event itself: a news carousel must not show made-up people or
 * scenes that pass for what happened (CEO decision of 15 Dec 2026), and the slide says "Ilustrasi AI" on it.
 */
export function boostIllustrationPrompt(topic: string, slide: Pick<ScriptSlide, 'title' | 'body'>,
  { visual = '', palette = '', shape = 'wide' }: { visual?: string; palette?: string; shape?: SlotShape } = {}): string {
  const says = [slide.title, slide.body].map(part => part.trim()).filter(Boolean).join('. ')
  return [
    'The key picture for one slide of a premium news carousel on Instagram. It must stop the scroll and be understood in one second without any text.',
    visual ? `Scene: ${visual}.` : 'Scene: one concrete everyday object or place that stands for what the slide says.',
    `What the slide says (for meaning only, never write it in the picture): ${says || topic}.`,
    `The topic: ${topic}.`,
    'Look: high-end editorial 3D render, like a magazine cover. One bold idea, real tactile materials, rich colour, cinematic studio light with deep soft shadows, crisp detail, strong depth.',
    palette ? `Colours shared by every slide: ${palette}.` : '',
    COMPOSITION[shape],
    'The scene fills the frame edge to edge: no white or empty background, no borders, no collage, no split screen.',
    'No people, faces, hands or crowds, no public figures. Do not depict or recreate the news event, an accident, a disaster or a crime.',
    'No text, letters, numbers, flags, watermarks, real logos or real app icons: use plain generic shapes instead.',
  ].filter(Boolean).join('\n')
}
