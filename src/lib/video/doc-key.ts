import type { VideoDoc } from './doc'
import { parseVideoDoc } from './validate'

const sorted = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1))) : value

/**
 * What a document shows, as a short text (cyrb53): equal for equal contents, also when the database gave its fields back
 * in another order. A finished file keeps it, so undoing a change brings the file back instead of asking for a new one.
 */
export function docKey(doc: unknown): string {
  const text = JSON.stringify(parseVideoDoc(doc), sorted)
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** Whether a finished file still shows this document. Files from before the key go by the revision. */
export function isCurrent(file: { revision: number; docKey?: string }, project: { revision: number; doc: VideoDoc }): boolean {
  if (file.revision === project.revision) return true
  try {
    return file.docKey === docKey(project.doc)
  } catch {
    return false
  }
}
