import 'server-only'
import { runLogged } from './ai'
import { imageModel } from './app-settings'
import { BlogError } from './blog'
import { storeCover, storeImage } from './blog-images'
import type { BlogCover, BlogImageData } from './blog-options'
import { imageErrorMessage } from './image-ai'
import { generateImage } from './nine-router'

/** The looks offered in the dialog's Generate AI tab, each a phrase for the prompt. */
export const BLOG_IMAGE_STYLES = {
  foto: 'a natural, realistic editorial photograph, soft daylight, shallow depth of field',
  ilustrasi: 'a clean flat vector illustration with soft shapes and a calm palette',
  '3d': 'a soft 3D render with rounded objects and gentle studio lighting',
  minimalis: 'a minimal composition with plenty of empty space and one clear subject',
} as const

export type BlogImageStyle = keyof typeof BLOG_IMAGE_STYLES
export const isBlogImageStyle = (value: unknown): value is BlogImageStyle => typeof value === 'string' && Object.hasOwn(BLOG_IMAGE_STYLES, value)

export const PROMPT_MAX = 600

/**
 * The prompt sent for a blog image: the admin's description in the chosen look, with the rules from SPEC.md §8 —
 * no real people, no third-party logos or brands, no fake interface text; the only brand shown is the demo Kopi Senja.
 */
export function blogImagePrompt(description: string, style: BlogImageStyle): string {
  return [
    `Blog article image, landscape 3:2: ${description.trim()}.`,
    `Style: ${BLOG_IMAGE_STYLES[style]}.`,
    'Rules: no recognizable real people or celebrities; no logos, trademarks or brand names of real companies; no fake app screens, user interface text or watermarks; no words or letters in the image unless the description asks for them.',
    'If a shop or brand appears, it is the fictional Indonesian coffee shop "Kopi Senja".',
  ].join('\n')
}

/** Draws one image for the blog and stores it like an upload (WebP, every width, AI metadata), or as a cover. */
export async function generateBlogImage(adminId: string, input: { prompt: string; style: BlogImageStyle; alt: string; cover: boolean }): Promise<BlogImageData | BlogCover> {
  const description = input.prompt.trim().slice(0, PROMPT_MAX)
  if (description.length < 10) throw new BlogError('Tulis deskripsi gambar minimal 10 karakter.')
  const prompt = blogImagePrompt(description, input.style)
  const model = await imageModel()
  try {
    // Logged like one AI slide image, marked as the blog's; an admin's request is unmetered.
    const b64 = await runLogged(adminId, 'content_slide', { purpose: 'blog', prompt }, () => generateImage({ prompt, size: '1536x1024', images: [] }, model), {
      model,
      unmetered: true,
      logOutput: (value) => ({ bytes: value.length }),
    })
    const bytes = Buffer.from(b64, 'base64')
    const source = { kind: 'ai' as const, alt: input.alt, nameHint: description }
    return input.cover ? await storeCover(bytes, source) : await storeImage(bytes, source)
  } catch (error) {
    if (error instanceof BlogError) throw error
    throw new BlogError(imageErrorMessage(error))
  }
}
