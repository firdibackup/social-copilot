import { templateSet } from '@/content/templates'
import { palettePreset } from './brand-presets'
import type { ScriptSlide } from './script-options'

/** What Buat in Template mode asks the worker for (content_jobs.payload.template). */
export interface TemplateJobRequest {
  slug: string
  /** "Pakai warna asli template": the template's own colours instead of the brand's. */
  original: boolean
  /** A ready palette (PALETTE_PRESETS id) picked in Buat for this post instead of the brand's colours. */
  palette?: string
  /** Photo slots no Aset photo fits are drawn by AI. Buat always asks for it; only jobs from before 16 Dec 2026 may hold false. */
  aiPhotos: boolean
  /** For the analytics only: "Biar AI pilih" or the owner's own choice, and the credits Buat showed. */
  pickedBy?: 'ai' | 'user'
  creditsShown?: number
}

export function parseTemplateRequest(value: unknown): TemplateJobRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const { slug, original, aiPhotos, pickedBy, creditsShown, palette } = value as Record<string, unknown>
  if (typeof slug !== 'string' || !templateSet(slug) || typeof original !== 'boolean' || typeof aiPhotos !== 'boolean') return null
  return {
    slug, original, aiPhotos,
    // An unknown id (an old browser's choice) keeps the brand's colours.
    ...(!original && palettePreset(palette) ? { palette: palette as string } : {}),
    ...(pickedBy === 'ai' || pickedBy === 'user' ? { pickedBy } : {}),
    ...(Number.isSafeInteger(creditsShown) && (creditsShown as number) >= 0 ? { creditsShown: creditsShown as number } : {}),
  }
}

/** The picture for one photo slot: a realistic photo of what the slide is about, never text, faces or news. */
export function slotPhotoPrompt(topic: string, slide: Pick<ScriptSlide, 'title' | 'body' | 'visual'>): string {
  const subject = [slide.title, slide.body].map(part => part.trim()).filter(Boolean).join('. ')
  return [
    'A realistic, high-quality photograph for one slide of an Instagram carousel.',
    slide.visual ? `What the picture shows, as the owner asked (it wins over the rest; only the rules on text, faces and news still hold): ${slide.visual}.` : '',
    `What the slide says: ${subject || topic}.`,
    `What the carousel is about: ${topic}.`,
    slide.visual ? 'Photograph exactly that, as a professional photographer would.'
      : 'Show objects, products, food, places or hands at work that fit it, as a professional photographer would.',
    'No text, letters, numbers, logos, watermarks or screens with writing. No recognisable faces, no public figures, no real news events.',
    'Natural light, clean composition, room around the subject.',
  ].filter(Boolean).join('\n')
}

/** How a photo slot is drawn: the size the image model is asked for, and where its main object goes. */
export type SlotShape = 'wide' | 'square' | 'tall'
export const slotShape = (width: number, height: number): SlotShape => {
  const ratio = width / Math.max(1, height)
  return ratio > 1.25 ? 'wide' : ratio > 0.9 ? 'square' : 'tall'
}

/** Where things go in each shape: labels lie on the top edge, a tall slot's text card on its lower half. */
export const COMPOSITION: Record<SlotShape, string> = {
  wide: 'Wide frame. The main object sits in the centre, large but fully inside the frame with a margin around it; the bottom tenth is only plain ground.',
  square: 'Square frame. The main object sits in the centre, large but fully inside the frame with a margin around it.',
  tall: 'Tall frame. The main object is large and sits fully between 10% and 55% of the height; the lower part continues as simple, darker ground, because a text card covers it.',
}

/**
 * A Boost FYP slide's picture: `scene` is what planVisuals chose for this slide from the story, `mood` the light all
 * slides of the carousel share. Never the event itself: a news carousel must not show made-up people or scenes that
 * pass for what happened (CEO decision of 15 Dec 2026). The slide carries no AI label (owner, 16 Dec 2026).
 */
export function boostIllustrationPrompt(topic: string, slide: Pick<ScriptSlide, 'title' | 'body' | 'visual'>,
  { scene = '', mood = '', shape = 'wide' }: { scene?: string; mood?: string; shape?: SlotShape } = {}): string {
  const says = [slide.title, slide.body].map(part => part.trim()).filter(Boolean).join('. ')
  return [
    'The picture for one slide of a news carousel on Instagram. Someone who sees only the picture must understand what the news is about.',
    `The news: ${topic}.`,
    slide.visual ? `Scene, as the owner asked (the rules at the end still hold): ${slide.visual}.` : scene ? `Scene: ${scene}.` : 'Scene: the real object or place this slide talks about, shown plainly.',
    `What the slide says (for meaning only, never write it in the picture): ${says || topic}.`,
    'Show only things that belong to this news. Add no products, food, drinks, plants or decoration from another subject.',
    'Look: photorealistic editorial photography for a news magazine. Real materials in their own natural colours, one clear subject, crisp detail, strong depth, light that draws the eye.',
    mood ? `Light and mood shared by every slide: ${mood}.` : '',
    COMPOSITION[shape],
    'The scene fills the frame edge to edge: no white or empty background, no borders, no collage, no split screen.',
    'No faces, crowds or public figures; hands are fine. Do not depict or recreate the news event, an accident, a disaster or a crime.',
    'Never draw a building, shop, room or branded product that the news names: an invented one passes for a photo of the real thing. Show the ordinary object it is about instead, up close.',
    'No text, letters, numbers, flags, watermarks, real logos or real app icons: use plain generic shapes instead.',
  ].filter(Boolean).join('\n')
}
