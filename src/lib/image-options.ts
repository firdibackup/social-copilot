/** Choices and limits of AI slides, shared by the editor and the server. */
import type { ContentLanguage } from './ai-language'
import type { SlideRole } from './brand-options'
import type { DesignStyleId } from './design-styles'
import type { TemplateMark } from './mark-options'

/**
 * `size` is what 9Router is asked for; `width` × `height` is what gets stored and published, whatever size the
 * provider actually returns (src/lib/slide-image.ts crops to it). 1.91:1 is left out: its 1536 px would exceed
 * Instagram's 1440 px width for no use a carousel needs.
 */
export const IMAGE_FORMATS = {
  '4:5': { label: 'Portrait 4:5', size: '1088x1360', aspect: '4:5 portrait', width: 1080, height: 1350 },
  '1:1': { label: 'Persegi 1:1', size: '1024x1024', aspect: '1:1 square', width: 1080, height: 1080 },
} as const

export type ImageFormat = keyof typeof IMAGE_FORMATS

/** Own keys only: `'toString' in IMAGE_FORMATS` is true. */
export const isImageFormat = (value: unknown): value is ImageFormat =>
  typeof value === 'string' && Object.hasOwn(IMAGE_FORMATS, value)

export const MAX_SLIDES = 10
/** How many of the owner's products one slide shows from their photos, e.g. three house types side by side. */
export const MAX_SLIDE_PRODUCTS = 3
export const SCENE_MAX_LENGTH = 1000
/** Room for an inner slide's subheading and two or three complete sentences. */
export const HEADLINE_MAX_LENGTH = 300
/**
 * A single post (one image, no carousel) has no practical text limit: it can be a whole text-led design such as a
 * cheat sheet of 20 examples, with the owner's own visual spec as its scene. Matches the topic limit.
 */
export const SINGLE_HEADLINE_MAX_LENGTH = 5000
export const SINGLE_SCENE_MAX_LENGTH = 3000

/** The text limit of a post's image: a single post's is far larger than a carousel slide's. */
export const headlineLimit = (single: boolean) => (single ? SINGLE_HEADLINE_MAX_LENGTH : HEADLINE_MAX_LENGTH)
export const sceneLimit = (single: boolean) => (single ? SINGLE_SCENE_MAX_LENGTH : SCENE_MAX_LENGTH)

export interface Slide {
  /** Written into the image exactly; empty means no text at all. */
  headline: string
  /** What the image shows. */
  scene: string
}

/** An image the owner attached, with what it should do on this slide: sent with an edit, or stored for a new post. */
export type ImageAttachment = { note: string } & ({ dataUrl: string } | { path: string })

export interface ImageInput extends Slide {
  format: ImageFormat
  /** The one brand reference image this slide follows, chosen for its role when the post was made. */
  referenceImageId: string | null
  /**
   * The design template it follows when the account has no references: a design_templates id, or the source_key of
   * a file imported from assets/contoh-desain for a slide planned before the import.
   */
  example: string | null
  /** The owner's real products, places or people the slide shows (at most MAX_SLIDE_PRODUCTS), main one first. */
  productGroupIds: string[]
  /** The very photos of those groups it shows, when the writer picked them (slide-photos.ts). */
  photoIds?: string[]
  /** What the AI changes in some of those photos, by id, because the owner asked for it; the others stay as they are. */
  photoChanges?: Record<string, string>
  /** The owner's attachment among those photos (ATTACHED_PHOTO), as a stored file. */
  attachedPhoto?: string | null
  includeLogo: boolean
  /**
   * Another slide as a data URL, so the carousel keeps one look; sent only when the slide has no reference or example
   * image of its own: the first inner slide for an inner slide, or the finished cover for a pola slide.
   */
  siblingImage: string | null
  /**
   * The owner's change to a slide that exists: its image as a data URL, their words, and what they mean for this image
   * in concrete terms ('' when unknown). `changesPhoto`: they asked for a change in the owner's photo itself (another
   * sky, a wall painted), so it is redrawn; otherwise its own pixels stay (photo-area.ts). Everything the request doesn't touch stays.
   */
  edit: { image: string; instruction: string; change: string; changesPhoto?: boolean } | null
  attachment: ImageAttachment | null
  /** Position in a carousel and the role the plan gave it, when there is one. */
  slide: { index: number; count: number; role: SlideRole | null } | null
  /** A ready palette picked for the post in Buat (PALETTE_PRESETS id): it replaces the brand kit's colours. */
  palette?: string | null
  /** A template-mode slide keeps its template's own colours, not the brand's (ignored with a palette). */
  original?: boolean
  /** A design style picked for the post in Buat: it replaces the brand kit's design style and visual style. */
  style?: DesignStyleId | null
  /** The post's content language: the swipe button's words on a pola slide. Indonesian when absent. */
  language?: ContentLanguage
  /**
   * A template-mode slide's design images (template-system.ts), as small data URLs: every template slide with its
   * role, and this post's finished cover and the slide just before this one, so the carousel is drawn in order.
   */
  design?: SlideDesign | null
  /** The post's id: in round robin all its slides go to the same image channel first (ImageRequest.group). */
  postId?: string
}

export interface SlideDesign {
  templates: { role: SlideRole | 'single'; dataUrl: string }[]
  /** A Carousely template pack (another brand's design), not the owner's own reference. */
  pack: boolean
  /** The template's small details for this slide's role, stamped afterwards. */
  marks: TemplateMark[]
  cover: string | null
  previous: string | null
}

/** What a slide keeps when the image service turned its picture down: only another instruction helps. */
export const PICTURE_REFUSED = 'AI tidak bisa membuat gambar ini. Ubah instruksinya, lalu coba lagi.'
