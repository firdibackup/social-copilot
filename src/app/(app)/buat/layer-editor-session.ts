'use client'

import { layerDraftKey } from '@/lib/layer-doc'
import { loadSlideLayersAction, saveSlideLayersAction, type LoadLayersResult } from './layer-actions'
import type { CanvasView } from './layer-editor-canvas'

/*
 * What Edit desain keeps between its pages while it is open, so moving to another page of the post feels like
 * moving on one canvas (as in Canva) rather than opening a new screen: each slide's stored layers, the editor's
 * view, and the pages still saving in the background.
 */

// ---------- Stored layers ----------

const loads = new Map<string, Promise<LoadLayersResult>>()
const results = new Map<string, LoadLayersResult>()

/** A slide's stored layers, fetched once; a failed fetch isn't kept, so the next try asks again. */
export function loadLayers(postId: string, assetId: string): Promise<LoadLayersResult> {
  let load = loads.get(assetId)
  if (!load) {
    load = loadSlideLayersAction({ postId, assetId }).then((result) => {
      if ('error' in result) loads.delete(assetId)
      else results.set(assetId, result)
      return result
    }, (error: unknown) => {
      loads.delete(assetId)
      throw error
    })
    loads.set(assetId, load)
  }
  return load
}

/** The stored layers when they've already arrived, for a page that opens at once. */
export const cachedLayers = (assetId: string) => results.get(assetId)

/** A slide saved (its asset replaced) or the editor closed: the next open asks the server again. */
export function forgetLayers(assetId?: string) {
  if (assetId) {
    loads.delete(assetId)
    results.delete(assetId)
  } else {
    loads.clear()
    results.clear()
  }
}

// ---------- The editor's view ----------

export interface EditorView {
  canvas: CanvasView | null
  panelTab: string | null
  drawerOpen: boolean
}

const views = new Map<string, EditorView>()

/** The zoom, scroll and open tool the post's editor was left with. */
export const editorView = (postId: string): EditorView => views.get(postId) ?? { canvas: null, panelTab: null, drawerOpen: true }

export function rememberView(postId: string, change: Partial<EditorView>) {
  views.set(postId, { ...editorView(postId), ...change })
}

// ---------- Saving in the background ----------

export interface SaveState {
  /** Slides still saving, by the asset they replace. */
  saving: ReadonlySet<string>
  /** The flattened picture of a slide just saved (old and new asset), shown until the post's own picture arrives. */
  previews: ReadonlyMap<string, string>
  /** The last background save that failed (the slide's asset, unchanged, and why); its changes stay in its local draft. */
  error: { assetId: string; message: string } | null
}

let state: SaveState = { saving: new Set(), previews: new Map(), error: null }
const listeners = new Set<() => void>()
const emit = (next: SaveState) => {
  state = next
  for (const listener of listeners) listener()
}

export const subscribeSaves = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export const saveState = () => state

/** One save at a time: each replaces an asset in the same post. */
let chain: Promise<void> = Promise.resolve()
/** Settles once every background save has; saving in the foreground or reordering waits for it. */
export const savesSettled = () => chain

/**
 * Saves a slide while the editor moves on to another page: `build` flattens it (a moment's work) and gives the form
 * for saveSlideLayersAction, throwing an error worded for the user. `preview`, the page as it looked, stands in for
 * it meanwhile; `onSaved` runs once the post lists the new picture (a router refresh, say).
 */
export function saveInBackground(input: {
  postId: string; assetId: string; build: () => Promise<FormData>; preview: string | null; failed: string; onSaved: () => void
}) {
  const { postId, assetId, build, preview, failed, onSaved } = input
  const previews = new Map(state.previews)
  if (preview) previews.set(assetId, preview)
  emit({ ...state, saving: new Set(state.saving).add(assetId), previews, error: null })
  chain = chain.then(async () => {
    const result = await build()
      .then((form) => saveSlideLayersAction(form).catch(() => ({ error: failed })))
      .catch((error: unknown) => ({ error: error instanceof Error && error.message ? error.message : failed }))
    const saving = new Set(state.saving)
    saving.delete(assetId)
    if ('error' in result) {
      const kept = new Map(state.previews)
      kept.delete(assetId)
      emit({ ...state, saving, previews: kept, error: { assetId, message: result.error } })
      return
    }
    try { window.localStorage.removeItem(layerDraftKey(assetId)) } catch { /* private mode */ }
    forgetLayers(assetId)
    // The new slide opens at once when it's picked next.
    await loadLayers(postId, result.assetId).catch(() => undefined)
    const next = new Map(state.previews)
    if (preview) next.set(result.assetId, preview)
    emit({ ...state, saving, previews: next })
    onSaved()
  })
}

export const clearSaveError = () => { if (state.error) emit({ ...state, error: null }) }
