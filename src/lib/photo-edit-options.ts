/**
 * "Ubah dengan AI" on a slide's photo. What the owner picked travels as the photo's note, as one of these codes, or as
 * their own words. Every group has its own switch (photo-edit.ts). Pure.
 */
export const PHOTO_EDITS = {
  sudut: {
    'sudut:atas': "Change the photo angle to from above, as if shot straight down over the table. The product's shape and colours must stay the same.",
    'sudut:samping': "Change the photo angle to from the side, level with the product. The product's shape and colours must stay the same.",
    'sudut:dekat': "Bring the photo closer to the product so the details are clear. Do not change the product's shape or the text on the packaging.",
  },
  elemen: {
    'elemen:es': 'Add a few ice cubes around the product. Do not cover the product, its text, or the logo on the packaging.',
    'elemen:biji': 'Add a few coffee beans around the product. Do not cover the product, its text, or the logo on the packaging.',
  },
  // Not for a model: the product is cut out and laid on another background.
  latar: { 'latar:kayu': '', 'latar:kafe': '', 'latar:polos': '' },
} as const

export type PhotoEditGroup = keyof typeof PHOTO_EDITS
export const PHOTO_EDIT_GROUPS = Object.keys(PHOTO_EDITS) as PhotoEditGroup[]

/** The codes as they are in the texts: `sudut:atas` is `sudut.atas` there. */
export const editCodes = (group: PhotoEditGroup): string[] => Object.keys(PHOTO_EDITS[group])
export const editGroup = (note: string): PhotoEditGroup | null => PHOTO_EDIT_GROUPS.find((group) => note in PHOTO_EDITS[group]) ?? null

/** Kept with a finished slide whose photo stayed as it was: its product could not be cut out whole. */
export const EDIT_KEPT = 'asli:latar'

/** The owner's own words may ask for anything, so they need every group in which the model draws the photo again. */
export const ownWordsAllowed = (groups: readonly PhotoEditGroup[]) => groups.includes('sudut') && groups.includes('elemen')
export const editAllowed = (note: string, groups: readonly PhotoEditGroup[]) => {
  if (note === EDIT_KEPT) return false
  const group = editGroup(note)
  return group ? groups.includes(group) : ownWordsAllowed(groups)
}

/** What the model is told; the owner's own words as they are. */
export const editCommand = (note: string): string => {
  const group = editGroup(note)
  return group ? (PHOTO_EDITS[group] as Record<string, string>)[note] : note
}

/** A photo the AI changed on a finished slide; `url` is the original, null when it can't be shown. */
export interface PhotoEdit { id: string; note: string; url: string | null }

/** What a finished slide asks for when the photo itself has to come back; no model reads it as a change of the photo. */
export const PHOTO_BACK = {
  id: 'Kembalikan foto asli di slide ini. Yang lain tetap sama.',
  en: 'Put the original photo back on this slide. The rest stays the same.',
}

const ASKS: [RegExp, PhotoEditGroup][] = [
  [/\b(?:dari (?:arah |sudut )?(?:atas|samping)|tampak (?:atas|samping)|lebih dekat|close[- ]?up|ganti sudut|from (?:above|the side)|top[- ]?down|closer)\b/i, 'sudut'],
  [/\b(?:tambah(?:kan|i)?|add)\s+(?!teks|tulisan|judul|text|title)\S/i, 'elemen'],
  [/\b(?:(?:ganti|ubah) latar|latar(?:nya| belakang(?:nya)?)? (?:kayu|kafe|polos|lain|baru)|latar(?:nya| belakang(?:nya)?)? (?:di)?(?:ganti|ubah)|change the background|(?:plain|wooden|new) (?:background|backdrop))\b/i, 'latar'],
]

/** The change a picture note asks for while the photo is still the original, if the owner may make it. */
export const askedEdit = (says: string, groups: readonly PhotoEditGroup[]): PhotoEditGroup | null =>
  ASKS.find(([words, group]) => groups.includes(group) && words.test(says))?.[1] ?? null
