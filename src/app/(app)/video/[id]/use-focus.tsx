'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VIDEO_MAX_MS, type VideoDoc } from '@/lib/video/doc'
import { componentOf, insideMs, opened, openPath, outsideMs, putBack } from '@/lib/video/engine/components'
import { docEndMs } from '@/lib/video/timeline'
import { overAll } from '@/lib/video/validate'
import { cx, SECONDARY } from './controls'
import { EditorContext, useEditor } from './editor-context'
import type { Edit } from './use-project'

const over = (doc: VideoDoc) => docEndMs(doc) > VIDEO_MAX_MS || overAll(doc) !== null

/**
 * The document the editor works on: the whole project, or what lies in the component that is open. What is changed in a
 * component goes back into the project, so saving, undo and the finished video know only the project.
 */
export function useFocus(root: { doc: VideoDoc; latest: () => VideoDoc; edit: Edit }, full: () => void) {
  const [wanted, setPath] = useState<readonly string[]>([])
  // The component may be gone after an undo.
  const path = useMemo(() => openPath(root.doc, wanted), [root.doc, wanted])
  const doc = useMemo(() => opened(root.doc, path) ?? root.doc, [root.doc, path])
  const names = useMemo(() => path.map((id, depth) => componentOf(opened(root.doc, path.slice(0, depth))!, id)!.name), [root.doc, path])
  const edit: Edit = (change, tag) => {
    let refused = false
    root.edit((whole) => {
      const view = opened(whole, path)
      const next = view && change(view)
      if (!next || next === view) return whole
      const made = putBack(whole, path, next)
      if (over(made) && !over(whole)) { refused = true; return whole }
      return made
    }, tag)
    if (refused) full()
  }
  return { path, names, doc, latest: () => opened(root.latest(), path) ?? root.latest(), edit, setPath }
}

/** Goes into a component and out again; the picture on the screen stays the same moment. */
export function useWayIn({ focus, latestRoot, playhead, seek, pause, select }: {
  focus: ReturnType<typeof useFocus>; latestRoot: () => VideoDoc; playhead: { get: () => number }; seek: (ms: number) => void; pause: () => void; select: (id: string | null) => void
}) {
  const { path, setPath } = focus
  const next = useRef<number | null>(null)
  // Only once the player shows the other document does the moment mean anything.
  useEffect(() => {
    if (next.current !== null) seek(next.current)
    next.current = null
  }, [path, seek])
  const go = (to: readonly string[], ms: number, selected: string | null) => { pause(); next.current = ms; setPath(to); select(selected) }
  return {
    open: (id: string) => {
      const now = focus.latest()
      if (componentOf(now, id)) go([...path, id], insideMs(now, id, playhead.get()), null)
    },
    /** Out to `depth` components deep; 0 is the whole project. Returns the moment it shows there. */
    close: (depth: number): number => {
      let ms = playhead.get()
      for (let at = path.length - 1; at >= depth; at--) ms = outsideMs(opened(latestRoot(), path.slice(0, at)) ?? latestRoot(), path[at], ms)
      if (depth < path.length) go(path.slice(0, depth), ms, path[depth])
      return ms
    },
  }
}

/** Everything in here works on the whole project, also while a component is open. */
export function Whole({ children }: { children: ReactNode }) {
  const editor = useEditor()
  return <EditorContext value={{ ...editor, ...editor.root }}>{children}</EditorContext>
}

/** A tool for the whole project only: while a component is open, the way out stands in its place. */
export function WholeOnly({ children }: { children: ReactNode }) {
  const { path, closeComponent } = useEditor()
  const t = useTranslations('video.komponen')
  const inside = path.length > 0
  return (
    <>
      {inside && (
        <div className="space-y-3 px-4 py-2">
          <p className="text-sm text-ink-muted">{t('wholeOnly')}</p>
          <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => closeComponent(0)}>{t('leave')}</button>
        </div>
      )}
      <div hidden={inside}><Whole>{children}</Whole></div>
    </>
  )
}
