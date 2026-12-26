'use client'

import { Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { useEditor } from './editor-context'

/** A file of the library on its way to the timeline: its id. */
export const DRAGGED_FILE = 'application/x-carousely-file'

/** Files dragged from the computer onto any part of the editor are uploaded into the library. */
export function DropZone() {
  const t = useTranslations('video.media')
  const { locked, finishAt, library, openPanel } = useEditor()
  const [over, setOver] = useState(false)
  const now = useRef({ open: false, take: (files: File[]) => void files })
  useEffect(() => {
    now.current = {
      open: !locked && !library.full && finishAt === null,
      take: (files) => { openPanel('media'); library.send(files, { from: 'media' }) },
    }
  })

  useEffect(() => {
    const fromComputer = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const drag = (event: DragEvent) => {
      if (!fromComputer(event)) return
      // Also when nothing is taken: the browser would open the file in place of the editor.
      event.preventDefault()
      event.dataTransfer!.dropEffect = now.current.open ? 'copy' : 'none'
      setOver(now.current.open)
    }
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setOver(false) }
    const drop = (event: DragEvent) => {
      if (!fromComputer(event)) return
      event.preventDefault()
      setOver(false)
      const files = [...event.dataTransfer!.files]
      if (files.length && now.current.open) now.current.take(files)
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  return over && (
    <div aria-hidden="true" className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-white/85 text-lg font-semibold text-ink">
      <Upload size={24} />{t('drop')}
    </div>
  )
}
