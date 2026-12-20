/** What the editor shows of a slide's revision. No server imports: the browser and the worker share it. */

/** Why a revision failed; the editor has a sentence for each (editor.slideEdits.error). */
export const EDIT_ERRORS = [
  /** The plan's AI quota is used up. */
  'quota',
  /** The free account's revisions are used up. */
  'trial',
  /** The AI is busy (429), still so after the retries. */
  'busy',
  /** The AI could not be reached, or took too long. */
  'connection',
  /** The AI or our own server failed. */
  'server',
  /** The AI answered without an image. */
  'refused',
  /** The slide left the post, or its image was replaced, meanwhile. */
  'changed',
  /** The post is being published. */
  'locked',
  'storage',
  /** The worker stopped on it three times. */
  'stopped',
] as const
export type EditErrorCode = (typeof EDIT_ERRORS)[number]

export interface SlideEdit {
  id: string
  /** The image being revised. */
  assetId: string
  /** The image that took its place. */
  resultAssetId: string | null
  status: 'active' | 'failed' | 'ready'
  errorCode: EditErrorCode | null
  instruction: string
  createdAt: string
}

export const isEditError = (value: unknown): value is EditErrorCode => (EDIT_ERRORS as readonly unknown[]).includes(value)
