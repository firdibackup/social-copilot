'use client'

import { AudioLines } from 'lucide-react'
import { plainUrl } from '@/lib/video/client'
import { pictureOf } from '@/lib/video/nested'
import { useEditor } from './editor-context'

/** The picture of a clip, small. */
export function ClipPicture({ clipId }: { clipId: string | null }) {
  const { doc, files } = useEditor()
  const media = doc.clips.find((clip) => clip.id === clipId)?.media
  if (!media) return <span className="flex size-full items-center justify-center text-ink-muted"><AudioLines size={18} aria-hidden="true" /></span>
  if (media.kind === 'color') return <span className="block size-full" style={{ background: media.color }} />
  const file = files[pictureOf(media)?.assetId ?? '']
  const picture = file?.posterUrl ?? (file?.kind === 'image' ? file.url : null)
  // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour, already small
  return picture ? <img src={plainUrl(picture)} alt="" loading="lazy" className="size-full object-cover" /> : null
}
