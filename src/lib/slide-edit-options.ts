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

/** A finished AI edit of a slide: the image it started from, the image it drew, and what the owner asked. */
export interface EditStep {
  from: string
  to: string
  instruction: string
}

/** The image Urungkan goes back to and the image Ulangi goes forward to, from the slide's image now. */
export interface SlideVersions {
  undo: string | null
  redo: string | null
}

/**
 * Undo goes back to the image the newest edit that drew `assetId` started from; redo goes to the newest image drawn from
 * `assetId`. `steps` are oldest first. After an undo the same edit is the redo, and a new edit from there wins it.
 */
export function slideVersions(steps: readonly EditStep[], assetId: string): SlideVersions {
  return {
    undo: steps.findLast((step) => step.to === assetId)?.from ?? null,
    redo: steps.findLast((step) => step.from === assetId)?.to ?? null,
  }
}

/** The instructions that made `assetId`, oldest first and at most `limit`: what an edit of it must keep. */
export function editTrail(steps: readonly EditStep[], assetId: string, limit: number): string[] {
  const trail: string[] = []
  const seen = new Set([assetId])
  let current = assetId
  while (trail.length < limit) {
    const step = steps.findLast((item) => item.to === current)
    if (!step || seen.has(step.from)) {
      if (step) trail.push(step.instruction)
      break
    }
    trail.push(step.instruction)
    seen.add(step.from)
    current = step.from
  }
  return trail.filter(Boolean).reverse()
}
