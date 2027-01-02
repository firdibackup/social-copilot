import { PICTURE_REFUSED } from './image-options'
import { storageFullMessage } from './storage-quota-options'

/** Failures the owner has to solve: a picture the AI turned down, or a full storage. */
const THEIRS = [PICTURE_REFUSED, storageFullMessage('id'), storageFullMessage('en')]

/** A slide whose picture failed through no fault of the owner's: the image service, or ours. */
export const lostPicture = ({ status, error }: { status: string; error: string | null }): boolean =>
  status === 'failed' && !THEIRS.includes(error ?? '')

/** The image service made none of a post's pictures. `slides` holds every slide, the finished ones too. */
export const allPicturesLost = (slides: { status: string; error: string | null }[]): boolean => slides.length > 0 && slides.every(lostPicture)
