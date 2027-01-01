'use client'

import { createContext, useContext, type RefCallback } from 'react'
import type { Library } from '@/components/use-video-library'
import type { Locale } from '@/i18n/locale-config'
import type { VideoDoc } from '@/lib/video/doc'
import type { PlayerState } from '@/lib/video/engine/browser/player'
import type { VideoCover, VideoMedia, VideoProjectDetail } from '@/lib/video/options'
import type { MediaActions } from './media-panel'
import type { ItemActions } from './use-actions'
import type { Cutouts } from './use-cutouts'
import type { Playhead } from './use-player'
import type { Edit, SaveState } from './use-project'
import type { RenderState } from './use-render'
import type { Voices } from './use-voices'

export const PANELS = ['media', 'voice', 'music', 'sfx', 'text', 'shapes', 'components', 'effects', 'transitions', 'captions', 'filters', 'cover'] as const
export type PanelId = (typeof PANELS)[number]
export type Tone = 'info' | 'bad'

/** Why a video is finished: to go on the schedule, or to be kept as a file. */
export type FinishGoal = 'schedule' | 'download'

/** What every part of the editor shares. A part reads it with `useEditor()` and takes no props of its own. */
export interface Editor {
  project: VideoProjectDetail
  locale: Locale

  /** What is worked on: the project, or what lies in the component that is open. */
  doc: VideoDoc
  /** The document this instant, for handlers that run after an await. */
  latest: () => VideoDoc
  /** Changes with the same `tag` in a row are one undo step. Does nothing while `locked`. */
  edit: Edit
  /** The same of the whole project, for what belongs to all of it. */
  root: Pick<Editor, 'doc' | 'latest' | 'edit' | 'total'>
  /** The components that are open, each in the one before it; empty for the whole project. */
  path: readonly { id: string; name: string }[]
  openComponent: (id: string) => void
  /** Out to `depth` components deep; without it one level up. */
  closeComponent: (depth?: number) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  save: SaveState
  revision: number
  flush: () => Promise<boolean>
  /** Another tab saved a newer version, or the video is being made: playing goes on, nothing can be changed. */
  locked: boolean

  /** Every selected item, in the order they were picked; ids that no longer exist are left out. */
  selection: readonly string[]
  /** The item the right panel shows: the last one picked. */
  selectedId: string | null
  /** Selects this one, several, or nothing. */
  select: (ids: string | readonly string[] | null) => void
  /** Adds it to the selection, or takes it out (Shift or ⌘ click). */
  toggleSelected: (id: string) => void
  /** The clip whose choice of another picture is open, or null. */
  replacing: string | null
  /** Selects the clip and opens that choice; null closes it. */
  replacePicture: (clipId: string | null) => void

  /** The preview's canvas goes here as its `ref`; it may be mounted again in another place. */
  canvasRef: RefCallback<HTMLCanvasElement>
  playing: boolean
  state: PlayerState
  playhead: Playhead
  seek: (ms: number) => void
  pause: () => void
  toggle: () => void
  total: number

  files: Readonly<Record<string, VideoMedia>>
  addFiles: (files: VideoMedia[]) => void
  actions: ItemActions
  media: MediaActions
  /** The account's files and uploads. */
  library: Library
  /** The backgrounds being taken away. */
  cutouts: Cutouts
  /** Every sentence of the video and the voice that reads it. */
  voices: Voices

  /** The open tool. */
  panel: PanelId
  openPanel: (panel: PanelId) => void
  /** Whether the cover is open: in the right panel on a laptop, a tool of its own on a phone. */
  coverOpen: boolean
  setCoverOpen: (open: boolean) => void

  /** Shows a short message at the bottom of the screen. */
  say: (text: string, tone?: Tone) => void

  /** The finished file and the job that makes it; also shown on the main button. */
  render: RenderState
  /** The cover made from a template, or null while a frame of the video is the cover. It isn't part of the video: a new one asks for no new file. */
  cover: VideoCover | null
  setCover: (cover: VideoCover | null) => void
  /** Where the playhead was when Jadwalkan or Ekspor was pressed (the cover), or null while its dialog is closed. */
  finishAt: number | null
  /** What the dialog was last opened for, and the way back to it when a call names nothing. */
  finishGoal: FinishGoal
  openFinish: (goal?: FinishGoal) => void
  closeFinish: () => void
}

export const EditorContext = createContext<Editor | null>(null)
export function useEditor(): Editor {
  const editor = useContext(EditorContext)
  if (!editor) throw new Error('useEditor needs the VideoEditor around it')
  return editor
}
