import type { ClipboardEvent } from 'react'

/**
 * The image in what was pasted. A screenshot comes as an image alone and a copied file with its name as text; text
 * copied from a document can carry a picture of itself, and stays text.
 */
export function pastedImage(event: ClipboardEvent): File | null {
  const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith('image/'))
  if (!image) return null
  const pasted = event.clipboardData.getData('text/plain')
  return pasted && pasted !== image.name ? null : image
}
