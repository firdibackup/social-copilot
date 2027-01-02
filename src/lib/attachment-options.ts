/** What the picture the owner attached is for: a photo on a slide, the look of every slide, or only its facts. */
export const ATTACHMENT_ROLES = ['show', 'design', 'read'] as const
export type AttachmentRole = (typeof ATTACHMENT_ROLES)[number]

/** The picture kept with an idea (content_ideas.attachment); no role while the owner hasn't said what it is for. */
export interface IdeaAttachment { path: string; role: AttachmentRole | null }

export const readAttachmentRole = (value: unknown): AttachmentRole | null => ATTACHMENT_ROLES.find((role) => role === value) ?? null

export function readIdeaAttachment(value: unknown): IdeaAttachment | null {
  if (typeof value !== 'object' || value === null) return null
  const { path, role } = value as Record<string, unknown>
  return typeof path === 'string' && path ? { path, role: readAttachmentRole(role) } : null
}

/** What a failed job says when the writer could not read the attached picture; the editor shows it in the app's language. */
export const PICTURE_UNREADABLE = 'Gambar lampiran tidak bisa dibaca Mimo, jadi naskah tidak ditulis supaya isinya tidak dikarang. Lampirkan gambar yang lebih jelas, atau ketik isinya di kotak topik. Kuota tidak berkurang.'
