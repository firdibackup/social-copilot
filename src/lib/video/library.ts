import type { AssetKind, VideoMedia } from './options'

/** What the Aset page and the editor sort the account's files by, under the same names in both. */
export const LIBRARY_GROUPS = ['image', 'video', 'audio', 'ai'] as const satisfies readonly (AssetKind | 'ai')[]
export type LibraryGroup = (typeof LIBRARY_GROUPS)[number]

/** Each file is in one group: a picture an AI drew isn't among the owner's photos. */
export const groupOf = (file: Pick<VideoMedia, 'kind' | 'origin'>): LibraryGroup => file.origin === 'ai' ? 'ai' : file.kind

/** Both parts of the library as one, newest first. */
export const newestFirst = <T extends { created_at: string }>(...lists: readonly (readonly T[])[]): T[] =>
  lists.flat().toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
