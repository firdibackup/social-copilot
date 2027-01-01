'use client'

import { useLocale, useTranslations } from 'next-intl'
import {
  ArrowDownToLine, ClipboardPaste, Crop, ArrowUpToLine, Bold, CaseUpper, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Flag, FlipHorizontal2, FlipVertical2, Image as ImageIcon, ImagePlus,
  Italic, LoaderCircle, Redo2, RotateCcw, Sparkles, Stamp, TextAlignCenter, TextAlignEnd, TextAlignStart, Trash2, TriangleAlert, Type,
  Underline, Undo2, Upload, X, Shapes, Copy, LockKeyhole, EyeOff, Frame as FrameIcon, ImageMinus, Layers, Move, Replace,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  BetweenVerticalStart, BetweenHorizontalStart, Download, Images, Group as GroupIcon, Ungroup, ListChecks, Plus, SlidersHorizontal, PanelsTopLeft, LayoutTemplate,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { FontPicker } from '@/components/font-picker'
import { useStorageFull } from '@/components/storage-full'
import type { Asset } from '@/lib/assets'
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from '@/lib/design-styles'
import { FIELD_PROMPT_LIMIT, fieldMaxChars, fieldReady } from '@/lib/design-fields'
import { flattenDoc, loadFonts, loadImage, prepareLayerUpload, renderLayerPng } from '@/lib/layer-canvas'
import type { GradientPreset } from '@/lib/gradients'
import {
  createHistory, docColors, duplicateLayer, emptyDoc, emptyFrame, fillFrame, isFontName, LAYER_LIMITS, layerDraftKey, layerImageUrl, newImageLayer, newOverlayLayer, newPathLayer, newTextLayer, newShapeLayer, normalizePath, pathPointsAbsolute, redo, reorder, TEXT_WEIGHTS, undo,
  type FrameLayer, type History, type ImageLayer, type Layer, type LayerDoc, type Reorder, type StrokeDash, type TextAlign, type TextLayer, type TextWeight, type ShapeLayer, type PathLayer,
} from '@/lib/layer-doc'
import { isLineKind } from '@/lib/shape-paths'
import { activeSlideSource, slideFileName, zipStore } from '@/lib/zip-store'
import { ADJUST_LIMITS, isNeutralAdjust, NEUTRAL_ADJUST, type ImageAdjust } from '@/lib/image-adjust'
import type { PostMedia } from '@/lib/posts'
import { presetTextLayer, type TextPresetId } from '@/lib/text-presets'
import {
  aiElementAction, loadSlideLayersAction, logoLayerAssetAction, magicFeedbackAction, resetSlideLayersAction, saveSlideLayersAction, splitObjectAction, uploadLayerImageAction, uploadLayerImageFromUrlAction,
  type EditorBrand,
} from './layer-actions'
import { AssetSourceSwitch, useAssetSource } from './asset-source'
import { cancelGeneration } from './cancel-generation'
import { withCropOf } from './layer-editor-crop'
import { AiElementCard, ElementResults, ElementSearch, IconMenu, iconPng, TextStyleMenu } from './layer-editor-elements'
import type { ElementIcon } from './layer-editor-icons'
import { FillControl, OverlayMenu, withFill } from './layer-editor-fill'
import { SplitObjectDialog, type SplitRun, type SplitSource } from './layer-editor-split'
import { placeBackgroundSplit, placeLayerSplit } from './layer-editor-split-place'
import { familyOf, fitDoc, LayerCanvas, layoutOf, PAGE_HEAD, type BaseTone } from './layer-editor-canvas'
import {
  cachedLayers, clearSaveError, editorView, forgetLayers, loadLayers, rememberView, saveInBackground, savesSettled, saveState, subscribeSaves,
} from './layer-editor-session'
import type { LoadLayersResult } from './layer-actions'
import { addLayer, AMEND_MS, editStep, nudgeLayer, readDraft, removeLayer, replaceLayer, sameDoc, updateHuggedText, updateLayer } from './layer-editor-gesture'
import type { PenResult } from './layer-editor-pen'
import { clipImageOf, clipIsPictureOnly, dragHasImage, frameAsImage, frameWithCrop, newFrameFromPreset, type ClipImage, type FramePreset } from './layer-editor-frame-math'
import { FrameMenu } from './layer-editor-frames'
import {
  alignLayers, allSelectable, cleanSelection, distributeLayers, duplicateLayers, groupForLayer, groupLayers, moveLayers, removeLayers,
  selectedGroup, toggleSelection, ungroupLayers, type LayerAlignment,
} from './layer-editor-select'
import { ColorPick, SwatchContext } from './layer-editor-color'
import { DashIcon, ShapeMenu } from './layer-editor-shapes'
import { copiedLayer, copyLayer, isTyping, pasteCopied, shortcutFor } from './layer-editor-shortcuts'
import { Thumbnail } from './thumbnail'
import { serializeLayerDraft } from '@/lib/layer-draft'
import { templateHug, templateTextRole, type TemplateSet } from '@/content/templates'
import { countTemplateSwapAction, templateSlidesAction } from './template-actions'
import { brandedSet, TemplateSets, type TemplateBrand } from './template-picker'
import { swapTemplatePage } from '@/lib/template-fill'
import { photoSlotIds, placeOwnPhotos } from '@/lib/template-photos'
import { slideTextBlocks } from '@/lib/template-slides'
import { applyBrandColors } from '@/lib/template-brand'
import { LayerToolbar } from './layer-editor-toolbar'
import { blankSet, templateSlides } from './template-slides'
import { EFFECT_DEFAULTS, EFFECT_LIMITS, FADE_DIRECTIONS, fadeDirection, withEffect, type Effect, type EffectKind, type FadeDirection } from '@/lib/effects'

interface Loaded {
  baseAssetId: string
  version: string | null
  hasOriginal: boolean
  fromMagic: boolean
  /** The slide has stored layers; a flat slide gets the ✨ Lapisan ajaib offer instead. */
  layered: boolean
  readOnly: boolean
  /** The doc as stored, text boxes fitted to their lines: what "no changes" means. */
  initial: LayerDoc
  /** The brand kit's fonts and colours, for Gaya teks and a new icon's colour. */
  brand: EditorBrand
}

/** A slide's stored layers (or none yet: an empty doc over the slide itself) as the editor opens them. */
function openSlide(result: Exclude<LoadLayersResult, { error: string }>, media: PostMedia): { loaded: Loaded } {
  const stored = result.layers
  return {
    loaded: {
      baseAssetId: stored?.baseAssetId ?? media.assetId,
      version: stored?.version ?? null,
      hasOriginal: stored?.hasOriginal ?? false,
      fromMagic: stored?.fromMagic ?? false,
      layered: stored !== null,
      readOnly: result.readOnly,
      initial: fitDoc(stored?.doc ?? emptyDoc(media.width, media.height)),
      brand: result.brand,
    },
  }
}

/** Changes kept on this device from an earlier visit, unless they match what's stored. */
function storedDraft(key: string, initial: LayerDoc): LayerDoc | null {
  let raw: string | null = null
  try { raw = window.localStorage.getItem(key) } catch { /* private mode */ }
  return readDraft(raw, initial)
}

/** The idle panel's sections; a selected layer or the image picker replaces them. */
/** Instagram's carousel limit. */
const MAX_SLIDES = 10
const PANEL_TABS = ['templates', 'text', 'elements', 'images', 'layers'] as const
type PanelTab = (typeof PANEL_TABS)[number]
/** An icon's and an AI element's first width on the slide, as fractions of the canvas width. */
const ICON_SHARE = 0.16
const ELEMENT_SHARE = 0.45
const INK = { light: '#171827', dark: '#FFFFFF' } as const

interface LayerEditorProps {
  postId: string
  /** The slide image being edited. */
  media: PostMedia
  /** 1-based, for the title. */
  slide: number
  slides: PostMedia[]
  onSlideChange: (assetId: string) => void
  onSlideMove?: (index: number, offset: -1 | 1) => void
  /** A template stored new slides (in order) after the post's own: refresh the post and open the first of them. */
  onSlidesAdded: (assetIds: string[]) => void
  /** Saves the post's pending edits before anything reads or replaces its slides. */
  onFlush: () => Promise<boolean>
  onClose: () => void
  /** Closes the editor and opens ✨ Lapisan ajaib for this slide; unset hides the offer. */
  onMagicLayers?: () => void
  /** What Pisahkan objek costs and what's left; unset hides it. */
  billing?: { rate: number; planCredits: number; credits: number | null; trial: number | null }
  /** The account's colours, handle and name, which templates take on; null keeps them as designed. */
  brand?: TemplateBrand | null
}

const WIDE_QUERY = '(min-width: 1024px)'
const watchWide = (notify: () => void) => {
  const media = window.matchMedia(WIDE_QUERY)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
/** Room for the tool rail and drawer left of the canvas (lg and up); narrower screens keep the tools in the sheet. */
const useWideScreen = () => useSyncExternalStore(watchWide, () => window.matchMedia(WIDE_QUERY).matches, () => false)

/** A background swapped by Pisahkan objek: `doc` is the step that did it, so undoing it brings the old one back. */
interface BackgroundSwap { doc: LayerDoc; assetId: string }

/** What the panel shows while adding an image: where it comes from, then the library. */
type Adding = 'image' | 'library' | null

const WEIGHT_NAME = { 300: 'light', 400: 'regular', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'extrabold' } as const satisfies Record<TextWeight, string>
const UPLOAD_ERRORS = new Set(['image_too_large', 'image_unreadable'])

// Read in event handlers only: when an edit burst started.
const clock = () => Date.now()
const FIELD = 'w-full rounded-lg border border-hairline bg-white px-2.5 py-2 text-sm text-ink focus:border-accent focus:outline-none disabled:bg-zinc-50 disabled:text-ink-muted'
const LABEL = 'mb-1 block text-xs font-medium text-ink-muted'
const TOOL = 'inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink transition-colors hover:bg-zinc-100 disabled:text-ink-soft disabled:hover:bg-transparent'
const CHIP = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-white px-3 text-sm font-medium text-ink transition-colors hover:bg-zinc-50 disabled:text-ink-soft disabled:hover:bg-white'
/** A pressed CHIP: its own colours, since CHIP's bg-white / text-ink would win over added ones. */
const CHIP_ON = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3 text-sm font-medium text-white transition-colors hover:bg-accent-deep'

/**
 * Edit desain: the slide as layers over its background, full screen. Changes stay in the browser (and a draft in
 * localStorage) until Simpan flattens them into a new slide image.
 */
export function LayerEditor({ postId, media, slide, slides, onSlideChange, onSlideMove, onSlidesAdded, onFlush, onClose, onMagicLayers, billing, brand = null }: LayerEditorProps) {
  const t = useTranslations('editor.layerEditor')
  const locale = useLocale()
  const router = useRouter()
  const storageFull = useStorageFull()
  const dialog = useRef<HTMLDialogElement>(null)
  const textArea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const lastEdit = useRef<{ key: string; at: number } | null>(null)
  const draftKey = layerDraftKey(media.assetId)
  const loadFailed = t('loadFailed')

  const [attempt, setAttempt] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  // A page fetched ahead (or just saved) opens at once, with no loading step between pages.
  const [opened] = useState(() => {
    const cached = cachedLayers(media.assetId)
    return cached && !('error' in cached) ? openSlide(cached, media) : null
  })
  const [loaded, setLoaded] = useState<Loaded | null>(opened?.loaded ?? null)
  const [history, setHistory] = useState<History | null>(() => (opened ? createHistory(opened.loaded.initial) : null))
  const [draft, setDraft] = useState<LayerDoc | null>(() => (opened && !opened.loaded.readOnly ? storedDraft(draftKey, opened.loaded.initial) : null))
  // Only another page of the same open editor keeps the zoom and scroll; opening the editor again starts fitted.
  const [openView] = useState(() => { const view = editorView(postId).canvas; return view?.restore ? view : null })
  const saves = useSyncExternalStore(subscribeSaves, saveState, saveState)
  const [selectedId, setPrimaryId] = useState<string | null>(null)
  /** The other layers of a selection of several (Shift+click, the marquee, ⌘A); `selectedId` leads. */
  const [extraIds, setExtraIds] = useState<string[]>([])
  /** One layer, or none: every single-layer path uses this, and it lets go of a selection of several. */
  const setSelectedId = (id: string | null) => {
    setPrimaryId(id)
    setExtraIds((current) => (current.length ? [] : current))
  }
  const [baseTone, setBaseTone] = useState<BaseTone>('dark')
  const [adding, setAdding] = useState<Adding>(null)
  const [library, setLibrary] = useState<Asset[] | null>(null)
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedbackSent, setFeedbackSent] = useState(false)
  const [, setFontTick] = useState(0)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [mobilePanel, setMobilePanel] = useState<'slides' | 'layers' | null>(null)
  const [layerPickMode, setLayerPickMode] = useState(false)
  const activeSlideButton = useRef<HTMLButtonElement>(null)
  const [drawing, setDrawing] = useState(false)
  /** Potong: the image being cropped, as it is so far; committed as one step when done. */
  const [cropDraft, setCropDraftState] = useState<ImageLayer | null>(null)
  // Mirrors cropDraft for handlers that can run twice before a render (a press outside, then the button pressed).
  const cropRef = useRef<ImageLayer | null>(null)
  const setCropDraft = (next: ImageLayer | null) => {
    cropRef.current = next
    setCropDraftState(next)
  }
  /** A bingkai being repositioned: the picture's natural size, for Atur ulang. */
  const cropSource = useRef<{ width: number; height: number; start: ImageLayer } | null>(null)
  /** The bingkai the image picker (upload or Aset) fills, instead of adding a picture layer. */
  const [frameTarget, setFrameTarget] = useState<string | null>(null)
  /** ⌘V: the editor's own layer, unless the system clipboard has a picture (decided by the paste event). */
  const pendingPaste = useRef<number | undefined>(undefined)
  const [splitOpen, setSplitOpen] = useState(false)
  const [splitOperation, setSplitOperation] = useState<string | null>(null)
  const [cancellingSplit, setCancellingSplit] = useState(false)
  const [swap, setSwap] = useState<BackgroundSwap | null>(null)
  // The open tool stays as it was on the last page; a first open starts on Elemen with its drawer out.
  const [panelTab, setPanelTab] = useState<PanelTab>(() => (PANEL_TABS as readonly string[]).includes(editorView(postId).panelTab ?? '') ? editorView(postId).panelTab as PanelTab : 'elements')
  const [drawerOpen, setDrawerOpen] = useState(() => editorView(postId).drawerOpen)
  useEffect(() => { rememberView(postId, { panelTab, drawerOpen }) }, [postId, panelTab, drawerOpen])
  const wide = useWideScreen()
  const [elementQuery, setElementQuery] = useState('')
  /** The colour picked for new icons; null follows the slide's ink colour. */
  const [iconColor, setIconColor] = useState<string | null>(null)
  const tt = useTranslations('editor.templates')
  /** Template: replace this slide's design, or add the pages after the post's slides. */
  const [replacing, setReplacing] = useState(true)
  const room = MAX_SLIDES - slides.length

  useEffect(() => {
    if (mobilePanel === 'slides') activeSlideButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [mobilePanel, media.assetId, slide, loaded])
  // Before paint: a page switch remounts the editor, and the dialog mustn't blink shut in between.
  useLayoutEffect(() => {
    const node = dialog.current
    if (node && !node.open) node.showModal()
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = overflow
    }
  }, [])

  // Reads the newest props, so a page refresh (a new `media` object, the same slide) never loads over unsaved edits.
  const showLoaded = useEffectEvent((result: LoadLayersResult) => {
    if ('error' in result) {
      setLoadError(result.error)
      return
    }
    const next = openSlide(result, media)
    setLoaded(next.loaded)
    setHistory(createHistory(next.loaded.initial))
    if (!next.loaded.readOnly) setDraft(storedDraft(draftKey, next.loaded.initial))
  })

  // Open: the stored layers, or an empty doc over the slide itself.
  useEffect(() => {
    if (opened && attempt === 0) return
    let live = true
    loadLayers(postId, media.assetId)
      .catch(() => ({ error: loadFailed }))
      .then((result) => {
        if (live) showLoaded(result)
      })
    return () => {
      live = false
    }
  }, [attempt, opened, postId, media.assetId, loadFailed])

  // The post's other pages are fetched ahead, so picking one never waits.
  useEffect(() => {
    for (const item of slides) if (!saveState().saving.has(item.assetId)) void loadLayers(postId, item.assetId).catch(() => undefined)
  }, [postId, slides])

  const doc = history?.present ?? null
  const readOnly = loaded?.readOnly ?? true
  /** Pisah ajaib on a slide with no layers yet: the whole-slide split, which runs outside the editor. */
  const wholeSlideSplit = loaded && !loaded.layered && !readOnly ? onMagicLayers ?? null : null
  // The swap holds while its step is done (in the past or trimmed from it), not once it has been undone.
  const swapped = swap && history && !history.future.includes(swap.doc) ? swap.assetId : null
  const background = swapped ?? loaded?.baseAssetId ?? media.assetId
  const dirty = Boolean(loaded && doc && !readOnly && (swapped !== null || !sameDoc(doc, loaded.initial)))

  // Fonts arrive after the first layout: measure again, and refit the boxes, once they have.
  const fontKey = doc ? [...new Set(doc.layers.flatMap((layer) => (layer.kind === 'text' ? [`${layer.font}:${layer.weight}`] : [])))].join('|') : ''
  useEffect(() => {
    if (!doc || !fontKey) return
    let live = true
    void loadFonts(doc, familyOf).then(() => {
      if (!live) return
      setFontTick((tick) => tick + 1)
      setHistory((current) => (current ? { ...current, present: fitDoc(current.present) } : current))
      setLoaded((current) => (current ? { ...current, initial: fitDoc(current.initial) } : current))
    })
    return () => {
      live = false
    }
    // Only a new font or weight needs a reload; `doc` is read for its families.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontKey])

  // The draft follows every change, so a lost connection or a closed tab doesn't lose the work.
  useEffect(() => {
    if (!doc || readOnly || draft) return
    const timer = window.setTimeout(() => {
      try {
        if (dirty) window.localStorage.setItem(draftKey, serializeLayerDraft(doc, loaded?.version ?? null))
        else window.localStorage.removeItem(draftKey)
      } catch { /* full or private: the editor still works */ }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [doc, dirty, readOnly, draft, draftKey, loaded?.version])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const forgetDraft = () => {
    try { window.localStorage.removeItem(draftKey) } catch { /* nothing kept */ }
  }

  /** One change into the history; a burst on the same `key` (typing, a colour drag) is one step. */
  function edit(next: LayerDoc, key?: string) {
    if (readOnly) return
    const now = clock()
    const amend = Boolean(key && lastEdit.current?.key === key && now - lastEdit.current.at < AMEND_MS)
    lastEdit.current = key ? { key, at: now } : null
    // A new edit after undoing Pisahkan objek drops that step for good, and with it the new background.
    if (swap && history?.future.includes(swap.doc)) setSwap(null)
    setHistory((current) => (current ? editStep(current, fitDoc(next), amend) : current))
  }

  // Several layers: they move, nudge, duplicate and go together; the panel and the single-layer tools step aside.
  const multiIds = doc && selectedId && extraIds.length ? cleanSelection(doc, [...extraIds, selectedId]) : []
  const multi = multiIds.length > 1
  const selected = multi ? null : doc?.layers.find((layer) => layer.id === selectedId) ?? null
  const selectionIds = multi ? multiIds : selected ? [selected.id] : []
  const activeGroup = doc && multi ? selectedGroup(doc, multiIds) : selected?.groupId
  /** A selection of any size within `within` (the doc the ids belong to); the last one leads. */
  function selectMany(ids: string[], within: LayerDoc | null = doc) {
    const clean = within ? cleanSelection(within, ids) : []
    setPrimaryId(clean.at(-1) ?? null)
    setExtraIds(clean.slice(0, -1))
    if (clean.length) setAdding(null)
  }
  function changeGroup(ungroup: boolean) {
    if (!doc || readOnly || working) return
    if (ungroup && activeGroup) edit(ungroupLayers(doc, activeGroup))
    else if (!ungroup && multi && !activeGroup) {
      const grouped = groupLayers(doc, multiIds)
      if (grouped !== doc) {
        selectMany(groupForLayer(grouped, multiIds[0]), grouped)
        edit(grouped)
      }
    }
  }
  function showMobilePanel(panel: 'slides' | 'layers' | null) {
    setAdding(null)
    setFrameTarget(null)
    setMobilePanel(panel)
    setSheetOpen(true)
    if (panel === 'layers') setPanelTab('layers')
  }
  function toggleMobilePanel(panel: 'slides' | 'layers') {
    if (mobilePanel === panel) {
      setMobilePanel(null)
      setSheetOpen(false)
    } else {
      showMobilePanel(panel)
    }
  }
  const editSelected = (change: (layer: Layer) => Layer, key?: string) => {
    if (!doc || !selected) return
    const changed = change(selected)
    edit(selected.kind === 'text' && changed.kind === 'text' ? updateHuggedText(doc, selected, changed, templateHug, layoutOf)
      : updateLayer(doc, selected.id, () => changed), key && `${key}:${selected.id}`)
  }
  const full = (doc?.layers.length ?? 0) >= LAYER_LIMITS.layers

  /** Potong: on a picture (double click, or the panel's button). */
  function startCrop(id: string) {
    const layer = doc?.layers.find((item) => item.id === id)
    if (!layer || layer.locked || layer.hidden || readOnly || working) return
    if (layer.kind === 'frame') return void startFrameCrop(layer)
    if (layer.kind !== 'image') return
    setDrawing(false)
    setAdding(null)
    setSelectedId(id)
    cropSource.current = null
    setCropDraft(layer)
  }

  /** Atur posisi on a bingkai: the picture pans and zooms inside the frame, which stays put. */
  async function startFrameCrop(frame: FrameLayer) {
    const assetId = frame.assetId
    if (!assetId) return
    setDrawing(false)
    setAdding(null)
    setSelectedId(frame.id)
    try {
      const image = await loadImage(layerImageUrl(assetId))
      const start = frameAsImage({ ...frame, assetId }, image.naturalWidth, image.naturalHeight)
      cropSource.current = { width: image.naturalWidth, height: image.naturalHeight, start }
      setCropDraft(start)
    } catch {
      setError(t('failed'))
    }
  }

  /** Atur ulang for a bingkai: the picture centred, covering the frame. */
  function resetFrameCrop(draft: ImageLayer): ImageLayer {
    const source = cropSource.current
    const frame = doc?.layers.find((item) => item.id === draft.id)
    if (!source || frame?.kind !== 'frame' || !frame.assetId) return draft
    const centred: FrameLayer = { ...frame }
    delete centred.crop
    return frameAsImage({ ...centred, assetId: frame.assetId }, source.width, source.height)
  }

  function docWithCrop(): LayerDoc | null {
    const draft = cropRef.current
    if (!draft || !doc) return doc
    const layer = doc.layers.find((item) => item.id === draft.id)
    if (!layer || (layer.kind !== 'image' && layer.kind !== 'frame')) return doc
    // A bingkai opened and closed without moving its picture: no step.
    const start = cropSource.current?.start
    if (layer.kind === 'frame' && start?.id === draft.id && JSON.stringify(start.crop) === JSON.stringify(draft.crop)) return doc
    const next = layer.kind === 'frame' ? frameWithCrop(layer, draft) : withCropOf(layer, draft)
    return JSON.stringify(next) === JSON.stringify(layer) ? doc : replaceLayer(doc, next)
  }

  /** Selesai: the crop session as one history step (none when nothing changed). */
  function finishCrop() {
    const next = docWithCrop()
    setCropDraft(null)
    if (next && next !== doc) edit(next)
  }

  function stepHistory(direction: 'undo' | 'redo') {
    lastEdit.current = null
    setHistory((current) => (current ? (direction === 'undo' ? undo(current) : redo(current)) : current))
  }

  function remove() {
    if (doc && multi) {
      edit(removeLayers(doc, multiIds))
      setSelectedId(null)
      return
    }
    if (!doc || !selected || selected.locked) return
    edit(removeLayer(doc, selected.id))
    setSelectedId(null)
  }

  function duplicate() {
    if (doc && multi) {
      const result = duplicateLayers(doc, multiIds)
      if (result.ids.length === 0) return setError(t('full', { max: LAYER_LIMITS.layers }))
      edit(result.doc)
      selectMany(result.ids, result.doc)
      return
    }
    if (!doc || !selected) return
    const result = duplicateLayer(doc, selected.id)
    if (!result.id) return
    edit(result.doc)
    setSelectedId(result.id)
  }

  function addShape(shape: ShapeLayer['shape']) {
    if (!doc || full) return
    setDrawing(false)
    const layer = newShapeLayer(doc, shape)
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
    setSheetOpen(true)
  }

  /** Bingkai: an empty frame, selected, ready for a picture. */
  function addFrame(preset: FramePreset) {
    if (!doc || full) return
    setDrawing(false)
    const layer = newFrameFromPreset(doc, preset)
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
    setSheetOpen(true)
  }

  /** The picture into the bingkai, shown from its centre. */
  function fillFrameWith(id: string, assetId: string) {
    if (!doc) return
    edit(updateLayer(doc, id, (layer) => (layer.kind === 'frame' ? fillFrame(layer, assetId) : layer)))
    setFrameTarget(null)
    setSelectedId(id)
  }

  /** Gambar's picker: for a new picture layer, or (`frameId`) to fill / replace a bingkai's picture. */
  function chooseImage(frameId: string | null) {
    setDrawing(false)
    setFrameTarget(frameId)
    setAdding('image')
    setSheetOpen(true)
  }

  /** Overlay gradien: the slide-sized gradient goes under the text, so it lifts the words off the photo. */
  function addOverlay(preset: GradientPreset) {
    if (!doc || full) return
    setDrawing(false)
    const layer = newOverlayLayer(doc, preset, t(`gradients.${preset.id}` as 'gradients.shadeBottom'))
    const text = doc.layers.findIndex((item) => item.kind === 'text')
    const layers = [...doc.layers]
    layers.splice(text < 0 ? layers.length : text, 0, layer)
    edit({ ...doc, layers })
    setSelectedId(layer.id)
    setSheetOpen(true)
  }

  /** Pisahkan objek, from the background or the selected picture; the result lands as one step. */
  async function runSplit(source: SplitSource): Promise<SplitRun> {
    if (!doc || readOnly) return { error: t('failed') }
    const layer = source === 'layer' && selected?.kind === 'image' ? selected : null
    if (source === 'layer' && !layer) return { error: t('split.layerHint') }
    if (full) return { error: t('split.full') }
    const operationId = crypto.randomUUID()
    setSplitOperation(operationId)
    const result = await splitObjectAction({
      postId, assetId: media.assetId, operationId,
      source: layer ? { kind: 'layer', layerAssetId: layer.assetId } : { kind: 'background' },
    }).catch(() => ({ error: t('split.failed') }))
    setSplitOperation(null)
    if ('error' in result) return storageFull(result.error) ? { error: null } : { error: result.error }
    // The dialog is modal while it runs, so `doc` is still the doc it started from.
    const placed = layer ? placeLayerSplit(doc, layer.id, result) : placeBackgroundSplit(doc, result)
    if (!placed) return { error: t('split.full') }
    const next = fitDoc(placed.doc)
    edit(next)
    if (!layer) setSwap({ doc: next, assetId: result.cleaned.assetId })
    setSelectedId(placed.layer.id)
    setSheetOpen(true)
    setSplitOpen(false)
    return { ok: true }
  }

  /**
   * Template: one page replaces this slide's design (its fill becomes the background, one undo step, saved with Simpan),
   * or the pages are stored as new slides after the post's own and the editor moves to the first of them.
   */
  async function applyTemplate(set: TemplateSet, pages: number[], adding = !replacing) {
    const replacing = !adding
    if (!doc || readOnly || working || pages.length === 0) return
    const page = set.doc.pages[pages[0]]
    if (replacing && (page.width !== doc.width || page.height !== doc.height)) return setError(tt('sizeMismatch'))
    setError(null)
    setWorking(tt('busy'))
    try {
      if (!replacing && !(await onFlush())) throw new Error(t('flushFailed'))
      const made = replacing ? await swappedSlide(set, pages[0], doc) : await templateSlides(brandedSet(set, brand), pages)
      if ('error' in made) {
        if (!storageFull(made.error)) setError(made.error)
        return
      }
      if (replacing) {
        const [slideMade] = made.slides
        const form = new FormData()
        form.set('file', slideMade.background.blob, 'latar.jpg')
        form.set('width', String(slideMade.background.width))
        form.set('height', String(slideMade.background.height))
        const uploaded = await uploadLayerImageAction(form)
        if ('error' in uploaded) {
          if (!storageFull(uploaded.error)) setError(uploaded.error)
          return
        }
        const next = fitDoc(slideMade.doc)
        edit(next)
        setSwap({ doc: next, assetId: uploaded.assetId })
        setSelectedId(null)
        void countTemplateSwapAction(postId).catch(() => undefined)
        return
      }
      const form = new FormData()
      form.set('postId', postId)
      for (const item of made.slides) {
        form.append('full', item.full.blob, 'slide.jpg')
        form.append('background', item.background.blob, 'latar.jpg')
        form.append('doc', JSON.stringify(item.doc))
      }
      const result = await templateSlidesAction(form)
      if ('error' in result) {
        if (!storageFull(result.error)) setError(result.error)
        return
      }
      // The editor moves to the new pages, so this one is saved as on switching pages (after: saving swaps its asset).
      setWorking(null)
      if (dirty || cropDraft ? await persist() : keepDraft()) onSlidesAdded(result.assetIds)
      else router.refresh()
    } catch (caught) {
      setError(caught instanceof Error && caught.message === t('flushFailed') ? caught.message : tt('failed'))
    } finally {
      setWorking(null)
    }
  }

  /**
   * Ganti slide ini: the new page carries this slide's words (each into a box of the same role), its photos in the new
   * photo slots, and the brand's colours, handle and name; the demo's text and photos stay out.
   */
  function swappedSlide(set: TemplateSet, pageIndex: number, current: LayerDoc) {
    const owner = brand?.owner ?? { handle: '', brand: '' }
    const blocks = slideTextBlocks(current).map(block => ({ text: block.text, role: templateTextRole(block.id) }))
    const swapped = swapTemplatePage(set.doc, pageIndex, blocks, owner)
    const tinted = brand?.tint ? applyBrandColors(swapped, set.slug, brand.tint).doc : swapped
    const photos = current.layers.flatMap(layer => layer.kind === 'frame' && layer.assetId && !layer.hidden ? [layer.assetId] : [])
    const own = Object.fromEntries(photoSlotIds(tinted).slice(0, photos.length).map((id, index) => [id, photos[index]]))
    return templateSlides({ ...set, slug: `${set.slug}:ganti`, photos: {}, doc: placeOwnPhotos(tinted, own) }, [0], own)
  }

  async function cancelSplit() {
    if (!splitOperation || cancellingSplit) return
    setCancellingSplit(true)
    const result = await cancelGeneration(postId, 'edit', splitOperation, locale)
    setCancellingSplit(false)
    if (result.error) setError(result.error)
  }

  /** Bentuk bebas: the canvas takes pen points until the outline is finished or cancelled. */
  function startDrawing() {
    if (!doc || full || readOnly) return
    setSelectedId(null)
    setAdding(null)
    setDrawing(true)
    // On phones the sheet would cover the slide.
    setSheetOpen(false)
  }

  function finishDrawing(result: PenResult | null) {
    setDrawing(false)
    if (!result || !doc || full) return
    const layer = newPathLayer(doc, result.points, result.closed)
    if (!layer) {
      setError(t('penFailed'))
      return
    }
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
    setSheetOpen(true)
  }

  function addText() {
    if (!doc || full) return
    setDrawing(false)
    const font = doc.layers.find((layer): layer is TextLayer => layer.kind === 'text')?.font ?? loaded?.brand.headingFont ?? DEFAULT_HEADING_FONT
    const layer = newTextLayer(doc, t('newText'), font, INK[baseTone])
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
    setSheetOpen(true)
    window.setTimeout(() => textArea.current?.select(), 0)
  }

  /** Gaya teks: an editorial style in the brand's fonts; the accent styles take the brand's first colour. */
  function addTextPreset(preset: TextPresetId, text: string) {
    if (!doc || full) return
    setDrawing(false)
    const brand = loaded?.brand
    const ink = INK[baseTone]
    const layer = presetTextLayer(doc, preset, text,
      { heading: brand?.headingFont ?? DEFAULT_HEADING_FONT, body: brand?.bodyFont ?? DEFAULT_BODY_FONT },
      { ink, accent: brand?.colors.find((color) => color !== ink) ?? ink })
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
    setSheetOpen(true)
    window.setTimeout(() => textArea.current?.select(), 0)
  }

  /** `share` sets the new layer's width as a fraction of the canvas width (an icon starts small), keeping its shape. */
  function addImage(assetId: string, role: ImageLayer['role'], width: number, height: number, share?: number) {
    if (!doc || full) return
    setDrawing(false)
    const fitted = newImageLayer(doc, assetId, role, width, height)
    const w = share ? Math.round(doc.width * share) : fitted.w
    const h = share ? Math.round((w * height) / Math.max(1, width)) : fitted.h
    const layer = { ...fitted, w, h, x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2) }
    edit(addLayer(doc, layer))
    setSelectedId(layer.id)
  }

  /** Ikon: drawn to a PNG in the chosen colour by the browser, then stored and placed like any uploaded picture. */
  async function addIcon(_item: ElementIcon, svg: SVGSVGElement) {
    if (!doc || readOnly || working || full) return
    try {
      await uploadImage(await iconPng(svg, iconColor ?? INK[baseTone]), null, ICON_SHARE)
      setSheetOpen(true)
    } catch {
      setError(t('elements.iconFailed'))
    }
  }

  /** Elemen AI: resolves to a message when nothing was placed. */
  async function runAiElement(prompt: string): Promise<string | null> {
    if (!doc || readOnly) return t('failed')
    if (full) return t('full', { max: LAYER_LIMITS.layers })
    const result = await aiElementAction({ prompt }).catch(() => ({ error: t('elements.aiFailed') }))
    if ('error' in result) {
      // A full storage also opens its own dialog; the card keeps the description either way.
      storageFull(result.error)
      return result.error
    }
    addImage(result.assetId, 'object', result.width, result.height, ELEMENT_SHARE)
    setSheetOpen(true)
    return null
  }

  async function addLogo() {
    setError(null)
    setWorking(t('preparingLogo'))
    const result = await logoLayerAssetAction().catch(() => ({ error: t('failed') }))
    setWorking(null)
    if ('error' in result) {
      if (!storageFull(result.error)) setError(result.error)
      return
    }
    addImage(result.assetId, 'logo', result.width, result.height)
  }

  /**
   * A picture from the device (the file picker, a drop or a paste): into the bingkai `frameId` when given, else a
   * new picture layer.
   */
  async function uploadImage(image: File | ClipImage, frameId: string | null = null, share?: number) {
    if (!doc || readOnly || working) return
    const frame = frameId ? doc.layers.find((layer) => layer.id === frameId && layer.kind === 'frame' && !layer.locked) : undefined
    if (!frame && full) {
      setError(t('full', { max: LAYER_LIMITS.layers }))
      return
    }
    const source = image instanceof File ? { file: image } : image
    setError(null)
    setWorking(t('uploading'))
    try {
      let result: Awaited<ReturnType<typeof uploadLayerImageAction>>
      if ('url' in source) {
        // A picture copied out of a web page: the server fetches it, the browser can't (CORS).
        result = await uploadLayerImageFromUrlAction(source.url).catch(() => ({ error: t('failed') }))
      } else {
        const prepared = await prepareLayerUpload(source.file)
        const form = new FormData()
        form.set('file', prepared.blob, prepared.blob.type === 'image/png' ? 'layer.png' : 'layer.jpg')
        form.set('width', String(prepared.width))
        form.set('height', String(prepared.height))
        result = await uploadLayerImageAction(form).catch(() => ({ error: t('failed') }))
      }
      if ('error' in result) {
        if (!storageFull(result.error)) setError(result.error)
        return
      }
      setAdding(null)
      // The editor is busy while uploading, so `doc` is still the doc it started from.
      if (frame) fillFrameWith(frame.id, result.assetId)
      else addImage(result.assetId, 'upload', result.width, result.height, share)
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : ''
      setError(UPLOAD_ERRORS.has(code) ? t(`uploadErrors.${code as 'image_too_large' | 'image_unreadable'}`) : t('failed'))
    } finally {
      setWorking(null)
    }
  }

  async function openLibrary() {
    setAdding('library')
    setSheetOpen(true)
    if (library) return
    setLibraryError(null)
    try {
      const response = await fetch('/api/content/assets', { cache: 'no-store' })
      if (!response.ok || response.redirected) throw new Error('library_unavailable')
      setLibrary((await response.json()) as Asset[])
    } catch {
      setLibraryError(t('libraryFailed'))
    }
  }

  /** Leaves the editor, asking first when there are unsaved changes; `then` runs once it's let go. */
  /** Leaves the editor; changes are saved first, as in Canva, and `then` runs once they are. */
  async function close(then: () => void = onClose) {
    if (working) return
    if ((dirty || cropDraft) && !(await persist())) return
    forgetLayers()
    then()
  }

  /** Flushes the debounce before this slide unmounts, including a draft not restored yet; false when it can't. */
  function keepDraft(): boolean {
    try {
      const next = docWithCrop()
      if (next && (dirty || next !== doc)) window.localStorage.setItem(draftKey, serializeLayerDraft(next, loaded?.version ?? null))
      return true
    } catch {
      setError(t('draftSaveFailed'))
      return false
    }
  }

  /**
   * Another page of the canvas opens in place, at once: this one, when it changed, is flattened here and sent in the
   * background (its draft stays on the device until the save lands).
   */
  const switching = useRef(false)
  async function switchSlide(assetId: string) {
    if (working || switching.current || assetId === media.assetId || saves.saving.has(assetId)) return
    switching.current = true
    try {
      if (dirty || cropDraft) {
        const build = saveJob()
        if (!build || !keepDraft()) return
        saveInBackground({ postId, assetId: media.assetId, build, preview: shownPage(), failed: t('failed'), onSaved: () => router.refresh() })
      } else if (!keepDraft()) return
      const canvas = editorView(postId).canvas
      if (canvas) rememberView(postId, { canvas: { ...canvas, restore: true } })
      onSlideChange(assetId)
    } finally {
      switching.current = false
    }
  }

  async function save() {
    if (await persist()) {
      forgetLayers()
      onClose()
    }
  }

  /**
   * Saving this slide as it is now: the doc and its background are fixed here, the flattening (a moment's work) waits
   * for the returned job, which gives the form for saveSlideLayersAction or throws an error worded for the user.
   */
  function saveJob(): (() => Promise<FormData>) | null {
    if (!doc || !loaded || readOnly) return null
    const savingDoc = docWithCrop() ?? doc
    const base = background
    const version = loaded.version ?? ''
    // Pisahkan objek on the background: the cleaned image becomes the doc's background.
    const cleaned = swapped && swapped !== loaded.baseAssetId ? swapped : null
    const assetId = media.assetId
    const flushFailed = t('flushFailed')
    const exportFailed = t('exportFailed')
    return async () => {
      if (!(await onFlush())) throw new Error(flushFailed)
      const prepared = await flattenDoc(savingDoc, base, familyOf).catch(() => { throw new Error(exportFailed) })
      const form = new FormData()
      form.set('file', prepared.blob, 'slide.jpg')
      form.set('width', String(prepared.width))
      form.set('height', String(prepared.height))
      form.set('postId', postId)
      form.set('oldAssetId', assetId)
      form.set('doc', JSON.stringify(savingDoc))
      form.set('expectedVersion', version)
      if (cleaned) form.set('backgroundAssetId', cleaned)
      return form
    }
  }

  /** The open page as it shows now (background and layers, half size), to stand in while it saves in the background. */
  function shownPage(): string | null {
    const render = dialog.current?.querySelector<HTMLElement>('[data-slide-render]')
    const base = render?.querySelector('img')
    const layers = render?.querySelector('canvas')
    if (!base || !layers || !base.naturalWidth) return null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(layers.width / 2)
      canvas.height = Math.round(layers.height / 2)
      const context = canvas.getContext('2d')
      if (!context) return null
      context.drawImage(base, 0, 0, canvas.width, canvas.height)
      context.drawImage(layers, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg', 0.85)
    } catch {
      return null
    }
  }

  /** Flattens this slide and swaps it into the post (after any page still saving); false, the error shown, when it didn't. */
  async function persist(): Promise<boolean> {
    if (!doc || !loaded || readOnly || working) return false
    const savingDoc = docWithCrop() ?? doc
    if (savingDoc !== doc) edit(savingDoc)
    const build = saveJob()
    if (!build) return false
    setError(null)
    setSelectedId(null)
    setDrawing(false)
    setCropDraft(null)
    setWorking(t('saving'))
    await savesSettled()
    const result = await build()
      .then((form) => saveSlideLayersAction(form).catch(() => ({ error: t('failed') })))
      .catch((caught: unknown) => ({ error: caught instanceof Error && caught.message ? caught.message : t('exportFailed') }))
    if ('error' in result) {
      setWorking(null)
      if (!storageFull(result.error)) setError(result.error)
      return false
    }
    forgetDraft()
    forgetLayers(media.assetId)
    router.refresh()
    return true
  }

  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function downloadSlide() {
    const snapshot = docWithCrop()
    if (!snapshot || working) return
    setError(null)
    setWorking(t('downloading'))
    try {
      saveBlob(await renderLayerPng(snapshot, background, familyOf), `carousely-slide-${String(slide).padStart(2, '0')}.png`)
    } catch {
      setError(t('exportFailed'))
    } finally {
      setWorking(null)
    }
  }

  /** Another slide's unsaved edits kept in this browser, drawn on its own background; null when it has none. */
  async function draftOfSlide(item: PostMedia): Promise<{ doc: LayerDoc; base: string } | null> {
    let raw: string | null = null
    try { raw = window.localStorage.getItem(layerDraftKey(item.assetId)) } catch { return null }
    if (!raw) return null
    const result = await loadSlideLayersAction({ postId, assetId: item.assetId })
    if ('error' in result || result.readOnly) return null
    const doc = readDraft(raw, fitDoc(result.layers?.doc ?? emptyDoc(item.width, item.height)))
    return doc ? { doc, base: result.layers?.baseAssetId ?? item.assetId } : null
  }

  /**
   * Every slide in one ZIP, each as the user last left it: the open slide with its edits (or its restorable draft when
   * Pulihkan is shown and nothing newer was edited), other slides with their unsaved drafts from this browser, else as
   * saved. Files drawn from unsaved edits are named "-draf". Drafts are only read here.
   */
  async function downloadAllSlides() {
    const snapshot = docWithCrop()
    if (!snapshot || working) return
    setError(null)
    setWorking(t('downloadingAll'))
    const png = async (draw: LayerDoc, base: string) => new Uint8Array(await (await renderLayerPng(draw, base, familyOf)).arrayBuffer())
    try {
      const entries = await Promise.all(slides.map(async (item, index) => {
        const number = String(index + 1).padStart(2, '0')
        if (index + 1 === slide) {
          // Reads the pending draft only: the ZIP never restores, writes or forgets it.
          const source = activeSlideSource({ readOnly, edited: dirty || cropDraft !== null, pendingDraft: draft !== null })
          return source.from === 'draft' && draft
            ? { name: slideFileName(number, 'png', true), data: await png(draft, loaded?.baseAssetId ?? media.assetId) }
            : { name: slideFileName(number, 'png', source.draft), data: await png(snapshot, background) }
        }
        const other = readOnly ? null : await draftOfSlide(item)
        if (other) return { name: slideFileName(number, 'png', true), data: await png(other.doc, other.base) }
        const response = await fetch(layerImageUrl(item.assetId))
        if (!response.ok) throw new Error('slide image')
        const type = response.headers.get('content-type') ?? ''
        const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'
        return { name: slideFileName(number, ext, false), data: new Uint8Array(await response.arrayBuffer()) }
      }))
      saveBlob(new Blob([zipStore(entries)], { type: 'application/zip' }), `carousely-${slides.length}-slide.zip`)
    } catch {
      setError(t('exportFailed'))
    } finally {
      setWorking(null)
    }
  }

  async function reset() {
    if (!(await confirmDialog({
      title: t('resetTitle'),
      description: t('resetDescription'),
      confirmLabel: t('reset'),
      tone: 'danger',
    }))) return
    setError(null)
    setWorking(t('resetting'))
    const result = await resetSlideLayersAction({ postId, assetId: media.assetId }).catch(() => t('failed'))
    if (result) {
      setWorking(null)
      if (!storageFull(result)) setError(result)
      return
    }
    forgetDraft()
    router.refresh()
    onClose()
  }

  async function feedback() {
    setFeedbackSent(true)
    const result = await magicFeedbackAction({ assetId: media.assetId }).catch(() => t('failed'))
    if (result) {
      setFeedbackSent(false)
      setError(result)
    }
  }

  /** ⌘C / ⌘X: the selected layer into the editor's clipboard, which every slide of this editor shares. */
  function copySelected(cut: boolean) {
    if (!doc || !selected) return
    copyLayer(selected)
    // A copied layer replaces whatever picture the system clipboard held, so ⌘V pastes the layer, as in Canva.
    void navigator.clipboard?.writeText(selected.kind === 'text' ? selected.text : '').catch(() => {})
    if (cut && !selected.locked && !readOnly) remove()
  }

  function paste() {
    if (!doc || readOnly) return
    const result = pasteCopied(doc)
    if (!result) {
      if (copiedLayer() && full) setError(t('full', { max: LAYER_LIMITS.layers }))
      return
    }
    setDrawing(false)
    setAdding(null)
    edit(result.doc)
    setSelectedId(result.layer.id)
  }

  /**
   * ⌘V with a picture on the system clipboard (a screenshot, "Copy image" in a browser, an image copied out of a page
   * such as Google, which brings only its HTML or address): into the selected empty or filled bingkai, else a new
   * picture layer. Without a picture it's the editor's own copied layer (copying one clears the system clipboard).
   */
  const pasteFromClipboard = useEffectEvent((event: ClipboardEvent) => {
    // While typing, text belongs to the field; a picture with no text would vanish there, so the slide takes it.
    if (isTyping(event.target) && !clipIsPictureOnly(event.clipboardData)) return
    const target = event.target as Node | null
    if (target && target !== document.body && !dialog.current?.contains(target)) return
    window.clearTimeout(pendingPaste.current)
    pendingPaste.current = undefined
    if (!doc || readOnly || working || drawing || cropDraft) return
    const image = clipImageOf(event.clipboardData)
    // Copying a layer empties the system clipboard (copySelected), so a picture there was copied after it and wins,
    // except a text layer's own words that happen to be an address.
    const copied = copiedLayer()
    const ownText = copied?.kind === 'text' && image && 'url' in image && copied.text.trim() === image.url
    if (copied && (!image || ownText)) {
      event.preventDefault()
      paste()
      return
    }
    if (!image) {
      // Something was copied, but not a picture (e.g. only text): say so rather than doing nothing.
      if (event.clipboardData?.types.length) setError(t('frames.pasteNone'))
      return
    }
    event.preventDefault()
    setAdding(null)
    void uploadImage(image, selected?.kind === 'frame' && !selected.locked ? selected.id : null)
  })
  useEffect(() => {
    const listen = (event: ClipboardEvent) => pasteFromClipboard(event)
    document.addEventListener('paste', listen)
    return () => {
      document.removeEventListener('paste', listen)
      window.clearTimeout(pendingPaste.current)
    }
  }, [])

  /**
   * Canva-style shortcuts (layer-editor-shortcuts.ts). Zoom and the shortcut list are the canvas's own, on the
   * document so they work wherever focus is. Ignored while typing in a field and while the pen is drawing (it owns
   * Enter, Esc, Backspace and Ctrl+Z, which take back a point).
   */
  function onKeyDown(event: React.KeyboardEvent) {
    // Cropping: Enter is Selesai (Esc too, through the dialog's cancel); no other shortcut runs meanwhile.
    if (cropDraft) {
      if (event.key === 'Enter' && !(event.target as Element).closest('button, input, select, textarea')) {
        event.preventDefault()
        finishCrop()
      }
      return
    }
    if (isTyping(event.target) || !doc || drawing || working) return
    const shortcut = shortcutFor(event)
    if (!shortcut || shortcut.kind === 'zoom' || shortcut.kind === 'help') return
    // Keys on a button (Delete on the layer list, ⌘C on Simpan…) still mean the slide; only Enter/Space are its own.
    const run = (action: () => void) => {
      event.preventDefault()
      action()
    }
    switch (shortcut.kind) {
      case 'undo': return run(() => stepHistory('undo'))
      case 'redo': return run(() => stepHistory('redo'))
      case 'group': if (multi && !activeGroup) return run(() => changeGroup(false)); return
      case 'ungroup': if (activeGroup) return run(() => changeGroup(true)); return
      case 'paste': {
        // Not prevented, so the browser's paste event still fires with the system clipboard; it decides (above).
        // Where a browser sends no paste event, the editor's layer pastes anyway.
        if (!copiedLayer()) return
        window.clearTimeout(pendingPaste.current)
        pendingPaste.current = window.setTimeout(paste, 80)
        return
      }
      case 'selectAll': {
        const ids = allSelectable(doc)
        return run(() => { if (ids.length) { selectMany(ids); setSheetOpen(true) } })
      }
      case 'add': {
        if (readOnly || full) return
        return run(() => {
          setAdding(null)
          if (shortcut.what === 'text') addText()
          else addShape(shortcut.what)
        })
      }
    }
    if (multi) {
      if (readOnly) return
      switch (shortcut.kind) {
        case 'duplicate': return run(duplicate)
        case 'remove': return run(remove)
        case 'nudge': return run(() => edit(moveLayers(doc, multiIds, shortcut.dx, shortcut.dy), 'nudge:multi'))
      }
      return
    }
    if (!selected) return
    if (shortcut.kind === 'copy') return run(() => copySelected(false))
    if (readOnly) return
    switch (shortcut.kind) {
      case 'cut': return run(() => copySelected(true))
      case 'duplicate': return run(duplicate)
      case 'lock': return run(() => editSelected((layer) => ({ ...layer, locked: !layer.locked })))
    }
    // A locked layer stays put, as in the panel.
    if (selected.locked) return
    switch (shortcut.kind) {
      case 'reorder': return run(() => edit(reorder(doc, selected.id, shortcut.to)))
      case 'remove': return run(remove)
      case 'nudge': return run(() => editSelected((layer) => nudgeLayer(layer, shortcut.dx, shortcut.dy, doc), 'nudge'))
    }
  }

  const labelOf = (layer: Layer) =>
    layer.name || (layer.kind === 'text'
      ? t('textLabel', { text: layer.text.replace(/\s+/g, ' ').trim().slice(0, 40) || '…' })
      : layer.kind === 'shape' ? t(`shapes.${layer.shape}`) : layer.kind === 'path' ? t('shapes.path')
        : layer.kind === 'frame' ? t('frames.label', { name: t(`shapes.${layer.shape}`) }) : t(`roles.${layer.role}`))
  const croppingFrame = Boolean(cropDraft && doc?.layers.some((layer) => layer.id === cropDraft.id && layer.kind === 'frame'))

  // Keep the tools available without taking canvas width when the drawer is open.
  const drawerShown = drawerOpen || adding !== null
  const toolTabs = (
    <div role="tablist" aria-label={t('panelTabs.label')} aria-orientation={wide ? 'vertical' : 'horizontal'}
      className={wide ? 'flex flex-col gap-1' : 'grid grid-cols-5 gap-0.5 rounded-xl border border-hairline bg-zinc-50 p-0.5'}>
      {PANEL_TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`layer-tab-${tab}`}
          aria-selected={panelTab === tab && (!wide || drawerShown)}
          aria-controls="layer-tabpanel"
          onClick={() => {
            // On the rail, the open tool's own button closes the drawer, as in Canva.
            if (wide && panelTab === tab && drawerShown && !adding) return setDrawerOpen(false)
            setAdding(null)
            setFrameTarget(null)
            setPanelTab(tab)
            setDrawerOpen(true)
          }}
          className={wide
            ? `flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent ${
              panelTab === tab && drawerShown ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-zinc-100 hover:text-ink'}`
            : `inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-1 text-xs font-semibold transition-colors pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-accent ${
              panelTab === tab ? 'bg-white text-ink shadow-[0_1px_2px_rgba(23,24,39,0.12)]' : 'text-ink-muted hover:text-ink'}`}
        >
          {tab === 'templates' ? <LayoutTemplate size={wide ? 18 : 14} aria-hidden="true" />
            : tab === 'text' ? <Type size={wide ? 18 : 14} aria-hidden="true" /> : tab === 'elements' ? <Shapes size={wide ? 18 : 14} aria-hidden="true" />
            : tab === 'images' ? <ImageIcon size={wide ? 18 : 14} aria-hidden="true" /> : <Layers size={wide ? 18 : 14} aria-hidden="true" />}
          {t(`panelTabs.${tab}`)}
        </button>
      ))}
    </div>
  )
  const toolPanel = !doc || !loaded ? null : (
    <div role="tabpanel" id="layer-tabpanel" aria-labelledby={`layer-tab-${panelTab}`} className="min-w-0 space-y-5">
      {full && panelTab !== 'layers' && <p className="text-xs text-ink-muted">{t('full', { max: LAYER_LIMITS.layers })}</p>}

      {panelTab === 'templates' && (
        <section className="min-w-0 space-y-4">
          <button type="button" onClick={() => void applyTemplate(blankSet(doc.width, doc.height), [0])} disabled={readOnly || Boolean(working) || (!replacing && room < 1)}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-hairline text-sm font-semibold text-ink transition-colors hover:border-accent hover:text-accent disabled:text-ink-soft disabled:hover:border-hairline">
            <Plus size={16} aria-hidden="true" />{tt('blank')}
          </button>
          <div role="radiogroup" aria-label={tt('tab')} className="grid grid-cols-2 gap-0.5 rounded-xl border border-hairline bg-zinc-50 p-0.5 text-xs font-semibold">
            {([true, false] as const).map((value) => <button key={String(value)} type="button" role="radio" aria-checked={replacing === value}
              onClick={() => setReplacing(value)}
              className={`min-h-10 rounded-lg px-2 leading-tight ${replacing === value ? 'bg-white text-ink shadow-[0_1px_2px_rgba(23,24,39,0.12)]' : 'text-ink-muted hover:text-ink'}`}>
              {tt(value ? 'replace' : 'add')}</button>)}
          </div>
          <p className="text-[11px] leading-relaxed text-ink-muted">{tt(replacing ? 'replaceHint' : 'addHint')}</p>
          <h3 className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{tt('sets')}</h3>
          <TemplateSets brand={brand} disabled={readOnly || Boolean(working)} many={!replacing} room={replacing ? 1 : room}
            onUse={(set, pages) => void applyTemplate(set, pages)} />
        </section>
      )}

      {panelTab === 'text' && (
        <>
          <div className="grid min-w-0">
            <AddButton icon={<Type size={18} aria-hidden="true" />} label={t('addText')} onClick={addText} disabled={full} />
          </div>
          <TextStyleMenu disabled={full} onAdd={addTextPreset} />
        </>
      )}

      {panelTab === 'elements' && (
        <>
          <ElementSearch value={elementQuery} onChange={setElementQuery} />
          {elementQuery.trim() ? (
            <ElementResults query={elementQuery} disabled={full} onShape={addShape} onIcon={(item, svg) => void addIcon(item, svg)} />
          ) : (
            <>
              <ShapeMenu disabled={full} drawing={drawing} onAdd={addShape} onDraw={() => (drawing ? setDrawing(false) : startDrawing())} />
              <IconMenu
                disabled={full}
                color={iconColor ?? INK[baseTone]}
                swatches={[...new Set([INK.light, INK.dark, ...loaded.brand.colors])].slice(0, 5)}
                onColor={setIconColor}
                onAdd={(item, svg) => void addIcon(item, svg)}
              />
              <FrameMenu disabled={full} onAdd={addFrame} />
            </>
          )}
        </>
      )}

      {panelTab === 'images' && (
        <>
          <section>
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <AddButton icon={<ImagePlus size={18} aria-hidden="true" />} label={t('addImage')} onClick={() => chooseImage(null)} disabled={full} />
              <AddButton icon={<Stamp size={18} aria-hidden="true" />} label={t('addLogo')} onClick={() => void addLogo()} disabled={full} />
            </div>
            {!full && (
              <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-ink-muted">
                <ClipboardPaste size={13} aria-hidden="true" className="mt-px shrink-0 text-ink-soft" />
                <span>{t('frames.pasteHint')}</span>
              </p>
            )}
          </section>
          <OverlayMenu backgroundUrl={layerImageUrl(background)} disabled={full} onAdd={addOverlay} />
        </>
      )}

      {panelTab === 'layers' && (
        <section>
          <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">{t('layers')}</h3>
            {doc.layers.length > 1 && <button type="button" aria-pressed={layerPickMode}
              onClick={() => setLayerPickMode((value) => !value)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent ${
                layerPickMode ? 'bg-accent-soft text-accent-deep' : 'text-ink-muted hover:bg-zinc-100 hover:text-ink'}`}>
              <ListChecks size={15} aria-hidden="true" />{t('multi.choose')}
            </button>}
          </div>
          {doc.layers.length === 0 ? (
            <p className="rounded-lg border border-dashed border-hairline px-3 py-4 text-center text-xs leading-relaxed text-ink-muted">{t('noLayers')}</p>
          ) : (
            <ul className="min-w-0 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
              {[...doc.layers].reverse().map((layer) => (
                <li key={layer.id}>
                  <button
                    type="button"
                    aria-pressed={selectionIds.includes(layer.id)}
                    disabled={layerPickMode && (layer.locked || layer.hidden)}
                    // Shift or ⌘/Ctrl + click adds to the selection or takes out of it, as on the slide.
                    onClick={(event) => {
                      setDrawing(false)
                      if (layerPickMode || event.shiftKey || event.metaKey || event.ctrlKey) selectMany(toggleSelection(selectionIds, layer.id))
                      else setSelectedId(layer.id)
                    }}
                    className={`flex min-h-11 w-full items-center gap-2.5 px-3 text-left text-sm transition-colors disabled:text-ink ${
                      selectionIds.includes(layer.id) ? 'bg-accent-soft/60 text-ink' : 'hover:bg-zinc-50'}`}
                  >
                    <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-ink-muted">
                      {layer.kind === 'text' ? <Type size={14} /> : layer.kind === 'shape' || layer.kind === 'path' ? <Shapes size={14} /> : layer.kind === 'frame' ? <FrameIcon size={14} /> : layer.role === 'logo' ? <Stamp size={14} /> : <ImageIcon size={14} />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{labelOf(layer)}</span>
                    {layer.locked && <LockKeyhole size={14} aria-label={t('lockedLayer')} />}
                    {layer.hidden && <EyeOff size={14} aria-label={t('hiddenLayer')} />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
  const picker = adding === 'image' ? (
    <ImageSource
      title={frameTarget ? t('frames.fillTitle') : undefined}
      onBack={() => { setAdding(null); setFrameTarget(null) }}
      onUpload={() => fileInput.current?.click()}
      onLibrary={() => void openLibrary()}
    />
  ) : adding === 'library' ? (
    <LibraryPicker
      library={library}
      error={libraryError}
      onRetry={() => { setLibrary(null); void openLibrary() }}
      onBack={() => setAdding('image')}
      onPick={(asset) => {
        if (frameTarget) fillFrameWith(frameTarget, asset.id)
        else addImage(asset.id, 'upload', asset.width, asset.height)
        setAdding(null)
      }}
    />
  ) : null
  const aiCard = billing ? (
      <AiElementCard disabled={full} rate={billing.rate} planCredits={billing.planCredits} credits={billing.credits} trial={billing.trial} onRun={runAiElement} />
    ) : null

  const swatches = {
    brand: loaded?.brand.colors ?? [],
    design: doc ? docColors(doc) : [],
  }

  /** Wide screens: every page of the post on the one canvas, at the canvas's zoom, as in Canva; this one is live. */
  const stack = wide ? (slideNode: ReactNode, scale: number) => (
    <>
      {slides.map((item, index) => {
        const active = item.assetId === media.assetId
        const width = Math.round((active && doc ? doc.width : item.width) * scale)
        const height = Math.round((active && doc ? doc.height : item.height) * scale)
        const saving = saves.saving.has(item.assetId)
        return (
          <section key={item.assetId} aria-label={t('pageLabel', { number: index + 1 })} aria-current={active ? 'page' : undefined}
            className="flex shrink-0 flex-col items-center">
            <PageBar number={index + 1} total={slides.length} width={width} active={active} saving={saving}
              disabled={working !== null || saves.saving.size > 0}
              onMove={!readOnly && onSlideMove ? (delta) => onSlideMove(index, delta) : undefined} />
            {active ? slideNode : (
              <button type="button" data-outside-slide="" onClick={() => void switchSlide(item.assetId)} disabled={working !== null || saving}
                aria-label={t('openSlide', { slide: index + 1 })} style={{ width, height }}
                className="relative block shrink-0 bg-white shadow-[0_18px_50px_-18px_rgba(23,24,39,0.45),0_0_0_1px_rgba(23,24,39,0.06)] outline-none transition-shadow hover:ring-2 hover:ring-accent/50 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-wait">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={saves.previews.get(item.assetId) ?? item.url} alt="" draggable={false} className="size-full object-contain select-none" />
              </button>
            )}
          </section>
        )
      })}
      {!readOnly && (
        <button type="button" data-outside-slide="" onClick={() => doc && void applyTemplate(blankSet(doc.width, doc.height), [0], true)}
          disabled={working !== null || room < 1} title={room < 1 ? tt('noRoom', { count: 0 }) : undefined}
          style={{ width: Math.round((doc?.width ?? media.width) * scale) }}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-white/70 text-sm font-semibold text-ink transition-colors hover:border-accent hover:text-accent disabled:opacity-50">
          <Plus size={16} aria-hidden="true" />{t('addPage')}
        </button>
      )}
    </>
  ) : undefined

  return (
    <SwatchContext value={swatches}>
    <dialog
      ref={dialog}
      aria-labelledby="layer-editor-heading"
      onCancel={(event) => {
        // Esc: let go of the selection first, then close.
        event.preventDefault()
        if (cropDraft) finishCrop()
        else if (drawing) setDrawing(false)
        else if (adding) setAdding(null)
        else if (!wide && mobilePanel) { setMobilePanel(null); setSheetOpen(false) }
        else if (selectedId) setSelectedId(null)
        else if (!wide && sheetOpen) setSheetOpen(false)
        else if (wide && drawerOpen) setDrawerOpen(false)
        else void close()
      }}
      onKeyDown={onKeyDown}
      // A file or web picture let go outside the canvas mustn't open in the tab (and lose the work); the canvas takes its own drops.
      onDragOver={(event) => { if (dragHasImage(event.dataTransfer)) event.preventDefault() }}
      onDrop={(event) => { if (dragHasImage(event.dataTransfer)) event.preventDefault() }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-clip bg-transparent p-0 backdrop:bg-[rgba(20,21,31,0.55)]"
      // Another page opening in place mustn't replay the modal's zoom-in, or every page grows 4% after the click.
      style={openView?.restore ? { animation: 'none' } : undefined}
    >
      <div className="flex h-dvh w-full flex-col overflow-clip bg-bg text-ink">
        {/* Top bar: icons on phones, so Simpan always fits. */}
        <header className="flex min-h-14 shrink-0 items-center gap-0.5 border-b border-hairline bg-white pr-2 pl-1 pt-[env(safe-area-inset-top)] md:gap-1 md:px-3">
          <button type="button" onClick={() => void close()} aria-label={t('close')} title={t('close')} className={TOOL} disabled={working !== null}>
            <X size={19} aria-hidden="true" />
          </button>
          <h2 id="layer-editor-heading" className="min-w-0 flex-1 px-1 font-display text-sm font-semibold md:text-base">
            <span className="block truncate md:hidden">{t('slideHeading', { slide })}</span>
            <span className="hidden truncate md:block">{t('title', { slide })}</span>
            {loaded && <span role="status" className="block truncate font-sans text-[11px] font-medium text-ink-muted">
              {t(readOnly ? 'viewOnly' : dirty || cropDraft || draft ? 'unsavedStatus' : 'savedStatus')}
            </span>}
          </h2>
          {loaded && <button type="button" onClick={() => void downloadSlide()} disabled={working !== null}
            aria-label={t('downloadSlide')} title={t('downloadSlide')} className={TOOL}>
            <Download size={18} aria-hidden="true" />
          </button>}
          {loaded && slides.length > 1 && <button type="button" onClick={() => void downloadAllSlides()} disabled={working !== null}
            aria-label={t('downloadAll')} title={t('downloadAll')} className={TOOL}>
            <Images size={18} aria-hidden="true" />
          </button>}
           {!readOnly && history && (
            <>
              <button type="button" onClick={() => stepHistory('undo')} disabled={history.past.length === 0 || working !== null} aria-label={t('undo')} title={`${t('undo')} (Ctrl+Z)`} className={TOOL}>
                <Undo2 size={18} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => stepHistory('redo')} disabled={history.future.length === 0 || working !== null} aria-label={t('redo')} title={`${t('redo')} (Ctrl+Shift+Z)`} className={TOOL}>
                <Redo2 size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={(!dirty && !cropDraft) || working !== null}
                className="ml-1 inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-3.5 text-sm md:px-4 font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-ink-soft"
              >
                {working === t('saving') && <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />}
                {t('save')}
              </button>
            </>
          )}
        </header>

        {loadError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p role="alert" className="text-sm text-red-700">{loadError}</p>
            <button type="button" onClick={() => { setLoadError(null); setAttempt((value) => value + 1) }} className={CHIP}>{t('retry')}</button>
          </div>
        ) : !doc || !loaded ? (
          <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-ink-muted">
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
            {t('loading')}
          </div>
        ) : (
          <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-clip lg:flex-row">
            <nav id="layer-slide-list" aria-label={t('slides')}
              className={`order-2 shrink-0 items-center gap-2 overflow-auto border-t border-hairline bg-white px-3 py-2 lg:hidden ${
                mobilePanel === 'slides' ? 'flex' : 'hidden'}`}>
              <p className="hidden items-baseline justify-between gap-1 pb-1 text-sm font-semibold text-ink lg:flex">
                {t('slideRail')}<span className="text-xs font-medium tabular-nums text-ink-muted">{slides.length}</span>
              </p>
              {!readOnly && onSlideMove && slides.length > 1 && (
                <div className="flex shrink-0 items-center justify-between gap-1 lg:border-b lg:border-hairline lg:pb-2">
                  <OrderButton icon={<ChevronUp size={16} aria-hidden="true" />} label={t('slideEarlier')}
                    onClick={() => onSlideMove(slide - 1, -1)} disabled={slide <= 1 || working !== null} />
                  <OrderButton icon={<ChevronDown size={16} aria-hidden="true" />} label={t('slideLater')}
                    onClick={() => onSlideMove(slide - 1, 1)} disabled={slide >= slides.length || working !== null} />
                </div>
              )}
              {slides.map((item, index) => {
                const active = item.assetId === media.assetId
                return <button key={item.assetId} ref={active ? activeSlideButton : undefined}
                  type="button" disabled={working !== null} onClick={() => {
                    if (active && !wide) { setMobilePanel(null); setSheetOpen(false) }
                    else switchSlide(item.assetId)
                  }} aria-current={active ? 'page' : undefined} aria-label={t('openSlide', { slide: index + 1 })}
                  className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-2 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 lg:flex-col lg:items-stretch lg:gap-1 lg:p-1.5 ${
                    active ? 'border-accent bg-accent-soft/60 text-accent-deep' : 'border-hairline text-ink-muted hover:bg-zinc-50'}`}>
                  <Thumbnail id={item.assetId} src={item.url} size={256}
                    className="h-10 w-8 rounded object-contain lg:aspect-[4/5] lg:h-auto lg:w-full lg:bg-bg" />
                  <span className="tabular-nums lg:px-1">{index + 1}</span>
                </button>
              })}
            </nav>
            {wide && (
              <div className="relative z-20 w-[68px] shrink-0 border-r border-hairline bg-white">
                <nav aria-label={t('panelTabs.label')} className="h-full overflow-y-auto p-1.5 [scrollbar-width:none]">
                  {toolTabs}
                </nav>
                {drawerShown && (
                  <aside aria-label={t(`panelTabs.${panelTab}`)}
                    className="absolute inset-y-0 left-full w-64 overflow-x-hidden overflow-y-auto overscroll-contain border-r border-hairline bg-white shadow-[8px_0_28px_-16px_rgba(23,24,39,0.4)] xl:w-72">
                    <fieldset disabled={readOnly || working !== null} className="m-0 w-full min-w-0 border-0 p-4">
                      {picker ?? toolPanel}
                    </fieldset>
                  </aside>
                )}
              </div>
            )}
            {/* Canvas: never squeezed to nothing by the sheet below it. */}
            <div className="relative order-1 flex min-h-[25dvh] min-w-0 flex-1 flex-col bg-bg lg:order-none">
              {(draft || readOnly || error || saves.error) && (
                <div className="shrink-0 space-y-2 px-3 pt-3 md:px-6">
                  {draft && (
                    <Banner tone="info">
                      <span className="flex-1">{t('draftFound')}</span>
                      <button type="button" className="font-semibold text-accent hover:text-accent-deep" onClick={() => {
                        edit(draft)
                        setDraft(null)
                      }}>{t('draftRestore')}</button>
                      <button type="button" className="text-ink-muted hover:text-ink" onClick={() => {
                        forgetDraft()
                        setDraft(null)
                      }}>{t('draftDiscard')}</button>
                    </Banner>
                  )}
                  {readOnly && <Banner tone="info">{t('readOnly')}</Banner>}
                  {error && <Banner tone="error">{error}</Banner>}
                  {saves.error && (
                    <Banner tone="error">
                      <span className="flex-1">
                        {t('pageSaveFailed', { number: slides.findIndex((item) => item.assetId === saves.error?.assetId) + 1 })}
                        <span className="block text-xs opacity-80">{saves.error.message}</span>
                      </span>
                      <button type="button" onClick={clearSaveError} aria-label={t('close')} className="text-ink-muted hover:text-ink"><X size={15} aria-hidden="true" /></button>
                    </Banner>
                  )}
                </div>
              )}
              {wide && selected && !cropDraft && !readOnly && (
                <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
                  <LayerToolbar layer={selected} page={doc ?? { width: media.width, height: media.height }} canDuplicate={!full}
                    onChange={editSelected} onReorder={(to) => doc && edit(reorder(doc, selected.id, to))} onDuplicate={duplicate} onRemove={remove} />
                </div>
              )}
              <div
                className={`flex min-h-0 min-w-0 flex-1 ${wide ? '' : 'p-3'}`}
                onPointerDown={(event) => { if (event.target === event.currentTarget && !drawing) setSelectedId(null) }}
              >
                <LayerCanvas
                  doc={cropDraft ? updateLayer(doc, cropDraft.id, (layer) => (layer.kind === 'image' ? withCropOf(layer, cropDraft)
                    : layer.kind === 'frame' ? frameWithCrop(layer, cropDraft) : layer)) : doc}
                  baseAssetId={background}
                  selectedId={selectedId}
                  extraIds={multi ? multiIds.filter((id) => id !== selectedId) : undefined}
                  onSelectMany={(ids) => {
                    if (drawing) return
                    selectMany(ids)
                    if (ids.length) { setMobilePanel(null); setSheetOpen(true) }
                  }}
                  readOnly={readOnly || working !== null}
                  labelOf={labelOf}
                  onSelect={(id) => {
                    if (drawing) return
                    setSelectedId(id)
                    if (id) { setAdding(null); setMobilePanel(null); setSheetOpen(true) }
                  }}
                  onCommit={(next) => edit(next)}
                  onEditText={() => {
                    setSheetOpen(true)
                    window.setTimeout(() => textArea.current?.focus(), 0)
                  }}
                  onBaseTone={setBaseTone}
                  drawing={drawing && !readOnly && working === null}
                  onDrawEnd={finishDrawing}
                  cropping={cropDraft}
                  onCropChange={setCropDraft}
                  onCropStart={startCrop}
                  onCropEnd={finishCrop}
                  cropFixed={croppingFrame}
                  onCropReset={croppingFrame ? resetFrameCrop : undefined}
                  onFillFrame={(id) => chooseImage(id)}
                  onDropImage={(image, frameId) => void uploadImage(image, frameId)}
                  stack={stack}
                  view={openView}
                  onViewChange={(next) => rememberView(postId, { canvas: next })}
                  placeholderUrl={saves.previews.get(media.assetId) ?? media.url}
                />
              </div>
              {working && (
                <div role="status" className="absolute inset-0 z-10 flex items-center justify-center bg-white/40 backdrop-blur-[1px]">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium shadow-[0_4px_20px_-6px_rgba(23,24,39,0.35)]">
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    {working}
                  </span>
                </div>
              )}
            </div>

            <aside
              aria-label={t('panel')}
              className="relative order-3 flex max-h-[42dvh] w-full min-w-0 shrink-0 flex-col overflow-clip border-t border-hairline bg-white lg:order-none lg:max-h-none lg:w-72 lg:border-t-0 lg:border-l xl:w-[326px]"
            >
              {/* A plain scroller around the fieldset: a scrolling <fieldset> isn't reliable in every browser. */}
              <div id="layer-properties-sheet" data-sheet-scroll
                className={`min-h-0 w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain lg:block ${sheetOpen && mobilePanel !== 'slides' ? '' : 'hidden'}`}>
                <fieldset
                  disabled={readOnly || working !== null}
                  className="m-0 w-full min-w-0 border-0 p-4"
                >
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/*"
                    tabIndex={-1}
                    aria-hidden="true"
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void uploadImage(file, frameTarget)
                    }}
                  />
                  <div className={selected || multi || mobilePanel === 'layers' ? 'hidden' : ''}>
                    <AiFieldSummary doc={doc} labelOf={labelOf} onSelect={id => { setDrawing(false); setSelectedId(id); setAdding(null) }} />
                  </div>
                  {!wide && picker ? picker : !wide && mobilePanel === 'layers' ? toolPanel : selected ? (
                    <LayerPanel
                      layer={selected}
                      doc={doc}
                      label={labelOf(selected)}
                      textArea={textArea}
                      onChange={editSelected}
                      onAlign={(alignment) => edit(alignLayers(doc, [selected.id], alignment))}
                      onUngroup={activeGroup ? () => changeGroup(true) : undefined}
                      onReorder={(to) => edit(reorder(doc, selected.id, to))}
                      onRemove={remove}
                      onDuplicate={duplicate}
                      onBack={() => setSelectedId(null)}
                      cropping={cropDraft?.id === selected.id}
                      onCrop={() => (cropDraft ? finishCrop() : startCrop(selected.id))}
                      onSplit={billing ? () => setSplitOpen(true) : undefined}
                      splitDisabled={full}
                      onFrameImage={() => chooseImage(selected.id)}
                      onFrameEmpty={() => editSelected((layer) => (layer.kind === 'frame' ? emptyFrame(layer) : layer))}
                    />
                  ) : multi ? (
                    <section aria-labelledby="layer-multi" className="min-w-0 space-y-3">
                      <h2 id="layer-multi" className="text-sm font-semibold text-ink">{t('multi.title', { count: multiIds.length })}</h2>
                      <PositionActions multiple={!activeGroup} distribute={!activeGroup && multiIds.length > 2 && !doc.layers.some(
                        (layer) => layer.groupId && multiIds.includes(layer.id),
                      )}
                        onAlign={(alignment) => edit(alignLayers(doc, multiIds, alignment))}
                        onDistribute={(axis) => edit(distributeLayers(doc, multiIds, axis))} />
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => changeGroup(Boolean(activeGroup))} className={`${CHIP} col-span-2`}>
                          {activeGroup ? <Ungroup size={15} aria-hidden="true" /> : <GroupIcon size={15} aria-hidden="true" />}
                          {t(activeGroup ? 'multi.ungroup' : 'multi.group')}
                        </button>
                        <button type="button" onClick={duplicate} disabled={full} className={CHIP}>
                          <Copy size={15} aria-hidden="true" />
                          {t('multi.duplicate')}
                        </button>
                        <button type="button" onClick={remove} className={`${CHIP} text-red-700 hover:bg-red-50`}>
                          <Trash2 size={15} aria-hidden="true" />
                          {t('multi.remove')}
                        </button>
                      </div>
                      <button type="button" onClick={() => setSelectedId(null)} className="text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline">
                        {t('multi.clear')}
                      </button>
                    </section>
                  ) : (
                    <div className="min-w-0 space-y-5">
                      {wide && <p className="text-sm leading-relaxed text-ink-muted">{t('selectLayerHint')}</p>}
                      {wholeSlideSplit && (
                        <section className="relative overflow-hidden rounded-xl border border-accent/25 bg-[linear-gradient(135deg,var(--color-accent-soft),#fff_70%)] p-3.5">
                          <p className="text-sm font-semibold text-ink">{t('magicCtaTitle')}</p>
                          <p className="mt-1 text-xs leading-relaxed text-ink-muted">{t('magicCtaDescription')}</p>
                          <button
                            type="button"
                            onClick={() => void close(wholeSlideSplit)}
                            className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-accent px-3.5 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-ink-soft"
                          >
                            <Sparkles size={15} aria-hidden="true" />
                            {t('magicCta')}
                          </button>
                        </section>
                      )}

                      {aiCard}

                      {!wide && toolTabs}
                      {!wide && toolPanel}

                      {(loaded.hasOriginal || loaded.fromMagic) && (
                        <section className="space-y-1 border-t border-hairline pt-4">
                          {loaded.fromMagic && (
                            <button type="button" onClick={() => void feedback()} disabled={feedbackSent} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-ink-muted transition-colors hover:bg-zinc-50 hover:text-ink disabled:text-emerald-700 disabled:hover:bg-transparent">
                              <Flag size={15} aria-hidden="true" />
                              {feedbackSent ? t('feedbackSent') : t('feedback')}
                            </button>
                          )}
                          {loaded.hasOriginal && (
                            <button type="button" onClick={() => void reset()} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-red-700 transition-colors hover:bg-red-50">
                              <RotateCcw size={15} aria-hidden="true" />
                              {t('reset')}
                            </button>
                          )}
                        </section>
                      )}
                    </div>
                  )}
                </fieldset>
              </div>
              <nav aria-label={t('mobileTools')} className="grid shrink-0 grid-cols-3 border-t border-hairline bg-white px-2 pb-[env(safe-area-inset-bottom)] lg:hidden">
                <MobileTool icon={<PanelsTopLeft size={17} />} label={t('slideRail')} panelId="layer-slide-list" open={mobilePanel === 'slides'}
                  onClick={() => toggleMobilePanel('slides')} />
                <MobileTool icon={selectionIds.length ? <SlidersHorizontal size={17} /> : <Plus size={18} />}
                  label={t(selectionIds.length ? 'format' : 'insert')} panelId="layer-properties-sheet" open={sheetOpen && mobilePanel === null}
                  onClick={() => {
                    if (sheetOpen && mobilePanel === null) return setSheetOpen(false)
                    if (!selectionIds.length && panelTab === 'layers') setPanelTab('text')
                    showMobilePanel(null)
                  }} />
                <MobileTool icon={<Layers size={17} />} label={t('layers')} panelId="layer-properties-sheet" open={mobilePanel === 'layers'}
                  onClick={() => toggleMobilePanel('layers')} />
              </nav>
            </aside>
          </div>
        )}
      </div>
      {splitOpen && billing && doc && (
        <SplitObjectDialog
          backgroundAssetId={background}
          layerAssetId={selected?.kind === 'image' ? selected.assetId : null}
          backgroundLocked={swapped !== null}
          rate={billing.rate}
          planCredits={billing.planCredits}
          credits={billing.credits}
          trial={billing.trial}
          onRun={runSplit}
          onCancelRun={() => void cancelSplit()}
          cancelling={cancellingSplit}
          onClose={() => setSplitOpen(false)}
        />
      )}
    </dialog>
    </SwatchContext>
  )
}

/** A page's head on the canvas, as wide as the page: its number, and moving it earlier or later in the post. */
function PageBar({ number, total, width, active, saving, disabled, onMove }: {
  number: number
  total: number
  width: number
  active: boolean
  saving: boolean
  disabled: boolean
  onMove?: (delta: -1 | 1) => void
}) {
  const t = useTranslations('editor.layerEditor')
  const button = 'inline-flex size-8 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-zinc-200/70 hover:text-ink disabled:opacity-35 disabled:hover:bg-transparent'
  // Zoomed far out the page is narrower than its label, so the bar keeps a readable width and the save note shrinks to its spinner.
  const narrow = width < 240
  return (
    <div data-outside-slide="" className="flex shrink-0 items-center justify-between gap-2" style={{ width: Math.max(width, 176), height: PAGE_HEAD }}>
      <p className={`flex min-w-0 items-center gap-2 whitespace-nowrap text-sm font-semibold tabular-nums ${active ? 'text-ink' : 'text-ink-muted'}`}>
        {t('pageLabel', { number })}
        {saving && <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted" title={t('saving')}><LoaderCircle size={12} className="animate-spin" aria-hidden="true" /><span className={narrow ? 'sr-only' : undefined}>{t('saving')}</span></span>}
      </p>
      {onMove && total > 1 && (
        <span className="flex shrink-0 items-center">
          <button type="button" className={button} aria-label={t('slideUp')} title={t('slideUp')} onClick={() => onMove(-1)} disabled={disabled || number <= 1}>
            <ChevronUp size={16} aria-hidden="true" />
          </button>
          <button type="button" className={button} aria-label={t('slideDown')} title={t('slideDown')} onClick={() => onMove(1)} disabled={disabled || number >= total}>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
        </span>
      )}
    </div>
  )
}

function MobileTool({ icon, label, panelId, open, onClick }: {
  icon: ReactNode; label: string; panelId: string; open: boolean; onClick: () => void
}) {
  return <button type="button" aria-controls={panelId} aria-expanded={open} onClick={onClick}
    className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-accent ${
      open ? 'bg-accent-soft/60 text-accent-deep' : 'text-ink-muted hover:text-ink'}`}>
    <span aria-hidden="true">{icon}</span>{label}
  </button>
}

const POSITION_CONTROLS = [
  ['left', AlignStartVertical], ['center', AlignCenterVertical], ['right', AlignEndVertical],
  ['top', AlignStartHorizontal], ['middle', AlignCenterHorizontal], ['bottom', AlignEndHorizontal],
] as const

function PositionActions({ multiple, distribute, onAlign, onDistribute }: {
  multiple?: boolean; distribute?: boolean; onAlign: (alignment: LayerAlignment) => void; onDistribute?: (axis: 'x' | 'y') => void
}) {
  const t = useTranslations('editor.layerEditor')
  return (
    <div className="space-y-2">
      <span className={LABEL}>{t(multiple ? 'arrange.selection' : 'arrange.page')}</span>
      <div className="grid grid-cols-3 gap-2">
        {POSITION_CONTROLS.map(([alignment, Icon]) => (
          <button key={alignment} type="button" onClick={() => onAlign(alignment)}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-hairline bg-white px-1.5 text-xs font-medium hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-accent">
            <Icon size={14} aria-hidden="true" />{t(`arrange.${alignment}`)}
          </button>
        ))}
      </div>
      {distribute && <div className="grid grid-cols-2 gap-2">
        <button type="button" className={CHIP} onClick={() => onDistribute?.('x')}><BetweenVerticalStart size={14} aria-hidden="true" />{t('arrange.spaceX')}</button>
        <button type="button" className={CHIP} onClick={() => onDistribute?.('y')}><BetweenHorizontalStart size={14} aria-hidden="true" />{t('arrange.spaceY')}</button>
      </div>}
    </div>
  )
}

function Banner({ tone, children }: { tone: 'info' | 'warning' | 'error'; children: ReactNode }) {
  const style = {
    info: 'border-hairline bg-white text-ink',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-800',
  }[tone]
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`mx-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-2 text-sm shadow-[0_1px_2px_rgba(23,24,39,0.04)] ${style}`}>
      {children}
    </p>
  )
}

function AddButton({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-hairline bg-white px-2 text-xs font-medium text-ink transition-[colors,transform] hover:-translate-y-px hover:border-accent/40 hover:bg-accent-soft/40 hover:text-accent disabled:translate-y-0 disabled:border-hairline disabled:bg-white disabled:text-ink-soft"
    >
      {icon}
      {label}
    </button>
  )
}

function AiFieldSummary({ doc, labelOf, onSelect }: { doc: LayerDoc; labelOf: (layer: Layer) => string; onSelect: (id: string) => void }) {
  const t = useTranslations('editor.layerEditor')
  const fields = doc.layers.filter(layer => layer.field && layer.field.mode !== 'static')
  const ready = fields.filter(layer => fieldReady(layer.field)).length
  return <details open className="mb-5 border-b border-hairline pb-4">
    <summary className="cursor-pointer text-sm font-semibold">{t('aiField')} <span className="text-ink-muted">({fields.length})</span></summary>
    <p className="mt-2 text-xs leading-relaxed text-ink-muted">{fields.length ? t('fieldsReady', { ready, total: fields.length }) : t('fieldsEmpty')}</p>
    {fields.length > 0 && <ul className="mt-2 space-y-1">
      {fields.map(layer => <li key={layer.id}><button type="button" onClick={() => onSelect(layer.id)}
        className="flex min-h-11 w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-zinc-50">
        {fieldReady(layer.field) ? <Sparkles size={15} className="mt-0.5 shrink-0 text-green-700" aria-hidden="true" />
          : <TriangleAlert size={15} className="mt-0.5 shrink-0 text-red-700" aria-hidden="true" />}
        <span className="min-w-0"><span className="block truncate text-xs font-medium">{labelOf(layer)}</span>
          <span className="mt-0.5 block truncate text-xs text-ink-muted">{fieldReady(layer.field)
            ? layer.field && 'prompt' in layer.field ? layer.field.prompt : t('fieldReady') : t('fieldNeedsPrompt')}</span></span>
      </button></li>)}
    </ul>}
  </details>
}

interface LayerPanelProps {
  layer: Layer
  doc: LayerDoc
  label: string
  textArea: React.RefObject<HTMLTextAreaElement | null>
  onChange: (change: (layer: Layer) => Layer, key?: string) => void
  onAlign: (alignment: LayerAlignment) => void
  onUngroup?: () => void
  onReorder: (to: Reorder) => void
  onRemove: () => void
  onDuplicate: () => void
  onBack: () => void
  /** Potong is on for this image. */
  cropping: boolean
  onCrop: () => void
  /** Pisahkan objek; unset hides it. */
  onSplit?: () => void
  splitDisabled: boolean
  /** Bingkai: pick a picture for it (or another one). */
  onFrameImage: () => void
  /** Bingkai: take its picture out, back to the placeholder. */
  onFrameEmpty: () => void
}

/** The selected layer's properties: text grouped as Huruf / Paragraf / Efek, images get their opacity. */
function LayerPanel({
  layer, doc, label, textArea, onChange, onAlign, onUngroup, onReorder, onRemove, onDuplicate, onBack, cropping, onCrop, onSplit, splitDisabled,
  onFrameImage, onFrameEmpty,
}: LayerPanelProps) {
  const t = useTranslations('editor.layerEditor')
  const index = doc.layers.findIndex((item) => item.id === layer.id)
  const last = doc.layers.length - 1
  const text = layer.kind === 'text' ? layer : null
  const setText = (change: Partial<TextLayer>, key?: string) =>
    onChange((current) => (current.kind === 'text' ? { ...current, ...change } : current), key)
  const setOpacity = (opacity: number) =>
    onChange((current) => ({ ...current, opacity }) as Layer, 'opacity')

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label={t('back')} className="-ml-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{label}</p>
      </div>

      {text && <div>
        <label htmlFor="layer-text" className={LABEL}>{t('text')}</label>
        <textarea id="layer-text" ref={textArea} value={text.text} disabled={layer.locked}
          maxLength={LAYER_LIMITS.text} rows={3}
          onChange={event => setText({ text: event.target.value }, 'text')}
          className={`${FIELD} max-h-40 min-h-20 resize-none text-base md:text-sm [field-sizing:content]`} />
      </div>}

      <label className="block">
        <span className={LABEL}>{t('layerName')}</span>
        <input value={layer.name ?? ''} placeholder={label} maxLength={120} disabled={layer.locked}
          onChange={(event) => onChange((current) => ({ ...current, name: event.target.value }), 'name')} className={FIELD} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(layer.locked)}
          onChange={(event) => onChange((current) => ({ ...current, locked: event.target.checked }))} />{t('lockedLayer')}</label>
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(layer.hidden)} disabled={layer.locked}
          onChange={(event) => onChange((current) => ({ ...current, hidden: event.target.checked }))} />{t('hiddenLayer')}</label>
      </div>

      <fieldset disabled={layer.locked} className="m-0 min-w-0 space-y-4 border-0 p-0 disabled:opacity-60">
      {onUngroup && <button type="button" className={CHIP} onClick={onUngroup}><Ungroup size={15} aria-hidden="true" />{t('multi.ungroup')}</button>}
      {!layer.hidden && !cropping && <PositionActions onAlign={onAlign} />}
      {(layer.kind === 'text' || layer.kind === 'image') && <Group title={t('aiField')}>
        <label className="block"><span className={LABEL}>{t('fieldMode')}</span>
          <select className={FIELD} value={layer.field?.mode ?? 'static'} onChange={event => onChange(current => ({ ...current,
            field: event.target.value === 'static' ? { kind: layer.kind, mode: 'static' }
              : layer.kind === 'text' ? { kind: 'text', mode: 'ai', prompt: '', length: 'auto' }
                : { kind: 'image', mode: 'ai_generate', prompt: '' },
          }))}>
            <option value="static">{t('fieldStatic')}</option>
            <option value={layer.kind === 'text' ? 'ai' : 'ai_generate'}>{t(layer.kind === 'text' ? 'fieldAiText' : 'fieldAiImage')}</option>
          </select>
        </label>
        {layer.field && (layer.field.mode === 'ai' || layer.field.mode === 'ai_generate') && <>
          <label className="block"><span className={LABEL}>{t('fieldPrompt')}</span>
            <textarea rows={3} maxLength={FIELD_PROMPT_LIMIT} className={FIELD} value={layer.field.prompt}
              onChange={event => onChange(current => current.field && 'prompt' in current.field
                ? { ...current, field: { ...current.field, prompt: event.target.value } } : current, 'fieldPrompt')} />
          </label>
          {!fieldReady(layer.field) && <p className="text-xs text-red-700">{t('fieldNeedsPrompt')}</p>}
          {layer.kind === 'text' && layer.field.mode === 'ai' && <>
            <label className="block"><span className={LABEL}>{t('fieldLength')}</span>
              <select className={FIELD} value={layer.field.length} onChange={event => {
                const length = event.target.value as 'auto' | 'short' | 'medium' | 'long'
                onChange(current => current.field?.mode === 'ai' ? { ...current, field: { ...current.field, length } } : current)
              }}>
                {(['auto', 'short', 'medium', 'long'] as const).map(value => <option key={value} value={value}>{t(`fieldLengths.${value}`)}</option>)}
              </select>
            </label>
            <p className="text-xs text-ink-muted">{t('fieldCapacity', { count: fieldMaxChars(layer.w, layer.h, layer.size, layer.lineHeight, layer.field.length) })}</p>
          </>}
          <p className="text-xs leading-relaxed text-ink-muted">{t('fieldExampleHint')}</p>
        </>}
      </Group>}
      <Group title={t('position')}>
        <div className="grid grid-cols-2 gap-2">
          {(['x', 'y', 'w', 'h', 'rotation'] as const).map((key) => (
            <label key={key} className="block min-w-0">
              <span className={LABEL}>{t(`coordinates.${key}`)}</span>
              <input type="number" value={Math.round((layer[key] ?? 0) * 100) / 100} className={FIELD}
                min={key === 'rotation' ? -360 : key === 'w' || key === 'h' ? 1 : undefined}
                max={key === 'rotation' ? 360 : undefined} step={1}
                onChange={(event) => {
                  const value = Number(event.target.value)
                  if (!Number.isFinite(value)) return
                  if (key === 'rotation' && (value < -360 || value > 360)) return
                  if ((key === 'w' || key === 'h') && (value < 1 || value > (key === 'w' ? doc.width : doc.height) * 4)) return
                  onChange((current) => key === 'rotation' ? { ...current, rotation: value }
                    : nudgeLayer({ ...current, [key]: value }, 0, 0, doc), key)
                }} />
            </label>
          ))}
        </div>
      </Group>

      {(layer.kind === 'shape' || layer.kind === 'path') && (() => {
        const line = layer.kind === 'shape' && isLineKind(layer.shape)
        const showFill = layer.kind === 'shape' ? !line : layer.fill
        const setPaint = (change: Partial<Omit<ShapeLayer, 'kind'> & Omit<PathLayer, 'kind'>>, key?: string) =>
          onChange((current) => current.kind === 'shape' || current.kind === 'path' ? { ...current, ...change } as Layer : current, key)
        return <Group title={layer.kind === 'path' ? t('shapes.path') : t(line ? 'shapeGroups.line' : 'shapeGroups.shape')}>
          {layer.kind === 'path' && <div className="space-y-1">
            <Switch label={t('pathFill')} checked={layer.fill} onChange={(fill) => setPaint(!fill && layer.strokeWidth === 0 ? { fill, strokeWidth: 6 } : { fill })} />
            <Switch label={t('pathClosed')} checked={layer.closed} onChange={(closed) => onChange((current) => {
              if (current.kind !== 'path') return current
              // The closing segment can change the drawn extent: refit the box around it.
              const normal = normalizePath(pathPointsAbsolute(current), closed)
              return normal ? { ...current, ...normal.box, points: normal.points, closed } : { ...current, closed }
            })} />
          </div>}
          {showFill && (
            <FillControl id="shape-fill" label={t('fill.label')} fill={{ color: layer.color, gradient: layer.gradient }}
              onChange={(fill, key) => onChange((current) => withFill(current, fill), key)} />
          )}
          <ColorPick label={t('strokeColor')} value={layer.strokeColor} onChange={(strokeColor) => setPaint({ strokeColor }, 'strokeColor')} />
          <Slider id="shape-stroke" label={t('strokeWidth')} min={line ? 1 : 0} max={100} step={1} value={layer.strokeWidth} display={`${layer.strokeWidth}px`}
            onChange={(strokeWidth) => setPaint({ strokeWidth }, 'strokeWidth')} />
          <div>
            <span id="shape-dash-label" className={LABEL}>{t('strokeStyle')}</span>
            <div role="radiogroup" aria-labelledby="shape-dash-label" className="grid grid-cols-3 gap-0.5 rounded-lg border border-hairline bg-zinc-50 p-0.5">
              {([undefined, 'dashed', 'dotted'] as const).map((dash) => {
                const on = layer.dash === dash
                const name = t(`strokeStyles.${dash ?? 'solid'}`)
                return (
                  <button key={dash ?? 'solid'} type="button" role="radio" aria-checked={on} title={name}
                    onClick={() => onChange((current) => withDash(current, dash))}
                    className={`flex min-h-9 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:min-h-11 ${
                      on ? 'bg-white text-accent shadow-[0_1px_2px_rgba(23,24,39,0.12)]' : 'text-ink-muted hover:text-ink'}`}>
                    <DashIcon dash={dash} />
                    <span className="truncate">{name}</span>
                  </button>
                )
              })}
            </div>
            {layer.strokeWidth === 0 && <p className="mt-1 text-[11px] text-ink-soft">{t('strokeStyleHint')}</p>}
          </div>
          {layer.kind === 'shape' && layer.shape === 'rect' && <Slider id="shape-radius" label={t('radius')} min={0} max={Math.min(1000, layer.w / 2, layer.h / 2)} step={1}
            value={layer.radius} display={`${layer.radius}px`} onChange={(radius) => setPaint({ radius }, 'radius')} />}
          {layer.kind === 'path' && <p className="text-[11px] leading-relaxed text-ink-soft">{t('pathEditHint')}</p>}
          <OpacitySlider value={layer.opacity ?? 1} onChange={setOpacity} />
        </Group>
      })()}

      {text && (
        <>
          <Group title={t('groups.type')}>
            <FontPicker
              id="layer-font"
              label={t('font')}
              labelClassName={LABEL}
              value={text.font}
              onChange={(font) => isFontName(font) && setText({ font })}
              className="h-10 rounded-lg border border-hairline bg-white px-2.5 text-sm text-ink hover:border-zinc-300"
            />
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_5rem] gap-2">
              <div className="min-w-0">
                <label htmlFor="layer-weight" className={LABEL}>{t('weight')}</label>
                <select
                  id="layer-weight"
                  value={text.weight}
                  onChange={(event) => setText({ weight: Number(event.target.value) as TextWeight })}
                  className={`${FIELD} h-10 py-0`}
                >
                  {TEXT_WEIGHTS.map((weight) => (
                    <option key={weight} value={weight}>{t(`weights.${WEIGHT_NAME[weight]}`)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="layer-size" className={LABEL}>{t('size')}</label>
                <input
                  id="layer-size"
                  type="number"
                  inputMode="numeric"
                  min={LAYER_LIMITS.size.min}
                  max={LAYER_LIMITS.size.max}
                  value={Math.round(text.size)}
                  onChange={(event) => {
                    const value = Number(event.target.value)
                    if (Number.isFinite(value) && value >= LAYER_LIMITS.size.min && value <= LAYER_LIMITS.size.max) setText({ size: value }, 'size')
                  }}
                  className={`${FIELD} h-10 py-0 tabular-nums`}
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <div role="group" aria-label={t('groups.type')} className="inline-flex rounded-lg border border-hairline bg-zinc-50 p-0.5">
                <Toggle label={t('bold')} on={text.weight >= 700} onClick={() => setText({ weight: text.weight >= 700 ? 400 : 700 })}>
                  <Bold size={16} aria-hidden="true" />
                </Toggle>
                <Toggle label={t('italic')} on={Boolean(text.italic)} onClick={() => setText({ italic: !text.italic })}>
                  <Italic size={16} aria-hidden="true" />
                </Toggle>
                <Toggle label={t('underline')} on={Boolean(text.underline)} onClick={() => setText({ underline: !text.underline })}>
                  <Underline size={16} aria-hidden="true" />
                </Toggle>
                <Toggle label={t('uppercase')} on={Boolean(text.uppercase)} onClick={() => setText({ uppercase: !text.uppercase })}>
                  <CaseUpper size={17} aria-hidden="true" />
                </Toggle>
              </div>
            </div>
            <FillControl id="text-fill" label={t('fill.label')} fill={{ color: text.color, gradient: text.gradient }}
              onChange={(fill, key) => onChange((current) => withFill(current, fill), key)} />
          </Group>

          <Group title={t('groups.paragraph')}>
            <div role="group" aria-label={t('align')} className="inline-flex rounded-lg border border-hairline bg-zinc-50 p-0.5">
              {(['left', 'center', 'right'] as TextAlign[]).map((align) => {
                const Icon = align === 'left' ? TextAlignStart : align === 'center' ? TextAlignCenter : TextAlignEnd
                return (
                  <Toggle key={align} label={t(`aligns.${align}`)} on={text.align === align} onClick={() => setText({ align })}>
                    <Icon size={16} aria-hidden="true" />
                  </Toggle>
                )
              })}
            </div>
            <Slider
              id="layer-line-height"
              label={t('lineSpacing')}
              min={LAYER_LIMITS.lineHeight.min}
              max={LAYER_LIMITS.lineHeight.max}
              step={0.05}
              value={text.lineHeight}
              display={text.lineHeight.toFixed(2)}
              onChange={(lineHeight) => setText({ lineHeight }, 'lineHeight')}
            />
            <Slider
              id="layer-letter-spacing"
              label={t('letterSpacing')}
              min={LAYER_LIMITS.letterSpacing.min}
              max={LAYER_LIMITS.letterSpacing.max}
              step={0.01}
              value={text.letterSpacing ?? 0}
              display={`${Math.round((text.letterSpacing ?? 0) * 100)}%`}
              onChange={(letterSpacing) => setText({ letterSpacing }, 'letterSpacing')}
            />
          </Group>

          <Group title={t('groups.effects')}>
            <OpacitySlider value={text.opacity ?? 1} onChange={setOpacity} />
            <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm text-ink">
              {t('shadow')}
              <input
                type="checkbox"
                role="switch"
                checked={Boolean(text.shadow)}
                onChange={(event) => setText({ shadow: event.target.checked })}
                className="peer sr-only"
              />
              <span aria-hidden="true" className="relative h-6 w-10 shrink-0 rounded-full bg-zinc-200 transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4" />
            </label>
            <LayerEffects layer={layer} onChange={onChange} />
          </Group>
        </>
      )}

      {layer.kind === 'frame' && (() => {
        const setFrame = (change: Partial<FrameLayer>, key?: string) =>
          onChange((current) => (current.kind === 'frame' ? { ...current, ...change } : current), key)
        return <Group title={t('frames.title')}>
          {layer.assetId ? (
            <div className="grid min-w-0 grid-cols-2 gap-2">
              {/* The picture in the frame, next to Atur posisi: what Ganti / Hapus act on. */}
              <div className="col-span-2 flex min-w-0 items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={layerImageUrl(layer.assetId)} alt="" draggable={false}
                  className="size-10 shrink-0 rounded-md bg-zinc-100 object-cover ring-1 ring-hairline pointer-coarse:size-11" />
                <button type="button" data-crop-ui="" onClick={onCrop} aria-pressed={cropping}
                  className={`${cropping ? CHIP_ON : CHIP} min-w-0 flex-1 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`}>
                  <Move size={15} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{cropping ? t('cropping.done') : t('frames.reposition')}</span>
                </button>
              </div>
              <button type="button" onClick={onFrameImage} disabled={cropping}
                className={`${CHIP} min-w-0 pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`}>
                <Replace size={15} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{t('frames.replace')}</span>
              </button>
              <button type="button" onClick={onFrameEmpty} disabled={cropping}
                className={`${CHIP} min-w-0 pointer-coarse:min-h-11 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:hover:text-ink-soft`}>
                <ImageMinus size={15} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{t('frames.removeImage')}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2.5 rounded-xl border-[1.5px] border-dashed border-accent/35 bg-accent-soft/25 px-3 py-4 text-center">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-white text-accent shadow-[0_1px_2px_rgba(23,24,39,0.1)] ring-1 ring-accent/15">
                <ImagePlus size={18} />
              </span>
              <p className="text-xs leading-relaxed text-ink-muted">{t('frames.emptyHint')}</p>
              <button type="button" onClick={onFrameImage}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none pointer-coarse:min-h-11">
                {t('frames.fill')}
              </button>
            </div>
          )}
          <ColorPick label={t('strokeColor')} value={layer.strokeColor} onChange={(strokeColor) => setFrame({ strokeColor }, 'strokeColor')} />
          <Slider id="frame-stroke" label={t('strokeWidth')} min={0} max={100} step={1} value={layer.strokeWidth} display={`${layer.strokeWidth}px`}
            onChange={(strokeWidth) => setFrame({ strokeWidth }, 'strokeWidth')} />
          {layer.shape === 'rect' && <Slider id="frame-radius" label={t('radius')} min={0} max={Math.min(1000, layer.w / 2, layer.h / 2)} step={1}
            value={layer.radius} display={`${layer.radius}px`} onChange={(radius) => setFrame({ radius }, 'radius')} />}
          <OpacitySlider value={layer.opacity ?? 1} onChange={setOpacity} />
        </Group>
      })()}

      {layer.kind === 'image' && (
        <Group title={t('groups.image')}>
          <div className={`grid min-w-0 gap-2 ${onSplit ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {/* Not "outside" the crop: pressing it while cropping is Selesai, not a new crop. */}
            <button type="button" data-crop-ui="" onClick={onCrop} aria-pressed={cropping}
              className={`${cropping ? CHIP_ON : CHIP} min-w-0`}>
              <Crop size={15} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{cropping ? t('cropping.done') : t('cropping.start')}</span>
            </button>
            {onSplit && (
              <button type="button" onClick={onSplit} disabled={splitDisabled} aria-haspopup="dialog" className={`${CHIP} min-w-0`}>
                <Sparkles size={15} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{t('split.button')}</span>
              </button>
            )}
          </div>
          <div role="group" aria-labelledby="image-flip-label" className="grid min-w-0 grid-cols-2 gap-x-2">
            <span id="image-flip-label" className={`${LABEL} col-span-2`}>{t('flip.label')}</span>
            {(['flipX', 'flipY'] as const).map((axis) => (
              <button key={axis} type="button" aria-pressed={Boolean(layer[axis])}
                aria-label={t(axis === 'flipX' ? 'flip.horizontal' : 'flip.vertical')}
                onClick={() => onChange((current) => {
                  if (current.kind !== 'image') return current
                  const next: ImageLayer = { ...current, [axis]: true }
                  if (current[axis]) delete next[axis]
                  return next
                })}
                className={`${layer[axis] ? CHIP_ON : CHIP} min-w-0`}>
                {axis === 'flipX' ? <FlipHorizontal2 size={15} aria-hidden="true" className="shrink-0" /> : <FlipVertical2 size={15} aria-hidden="true" className="shrink-0" />}
                <span aria-hidden="true" className="truncate">{t(axis === 'flipX' ? 'flip.horizontalShort' : 'flip.verticalShort')}</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-ink-soft">{t('imageResizeHint')}</p>
          <OpacitySlider value={layer.opacity ?? 1} onChange={setOpacity} />
          <ImageAdjustFields value={layer.adjust ?? NEUTRAL_ADJUST}
            onChange={(adjust, key) => onChange((current) => {
              if (current.kind !== 'image') return current
              const next: ImageLayer = { ...current, adjust }
              if (isNeutralAdjust(adjust)) delete next.adjust
              return next
            }, key)} />
        </Group>
      )}

      {layer.kind !== 'text' && <Group title={t('groups.effects')}><LayerEffects layer={layer} onChange={onChange} /></Group>}

      <div>
        <span className={LABEL}>{t('order')}</span>
        <div className="grid grid-cols-4 gap-1.5">
          <OrderButton icon={<ArrowUpToLine size={16} aria-hidden="true" />} label={t('orders.front')} onClick={() => onReorder('front')} disabled={index === last} />
          <OrderButton icon={<ChevronUp size={16} aria-hidden="true" />} label={t('orders.forward')} onClick={() => onReorder('forward')} disabled={index === last} />
          <OrderButton icon={<ChevronDown size={16} aria-hidden="true" />} label={t('orders.backward')} onClick={() => onReorder('backward')} disabled={index === 0} />
          <OrderButton icon={<ArrowDownToLine size={16} aria-hidden="true" />} label={t('orders.back')} onClick={() => onReorder('back')} disabled={index === 0} />
        </div>
      </div>

      <button type="button" onClick={onRemove} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-white text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:border-hairline disabled:text-ink-soft">
        <Trash2 size={15} aria-hidden="true" />
        {t('remove')}
      </button>
      </fieldset>
      <button type="button" onClick={onDuplicate} disabled={doc.layers.length >= LAYER_LIMITS.layers} className={`${CHIP} w-full`}>
        <Copy size={15} aria-hidden="true" />{t('duplicate')}
      </button>
      <p className="hidden text-[11px] leading-relaxed text-ink-soft md:block">{t('keys')}</p>
    </div>
  )
}

/** A shape or path with its stroke solid (no `dash` key at all, as stored docs expect) or dashed / dotted. */
function withDash(layer: Layer, dash: StrokeDash | undefined): Layer {
  if (layer.kind !== 'shape' && layer.kind !== 'path') return layer
  const next = { ...layer }
  if (dash) next.dash = dash
  else delete next.dash
  return next
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 text-sm text-ink">
      {label}
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer sr-only" />
      <span aria-hidden="true" className="relative h-6 w-10 shrink-0 rounded-full bg-zinc-200 transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-4" />
    </label>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 border-t border-hairline pt-3">
      <h3 className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{title}</h3>
      {children}
    </section>
  )
}

function Toggle({ label, on, onClick, children }: { label: string; on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex size-9 items-center justify-center rounded-md transition-colors pointer-coarse:size-10 ${on ? 'bg-white text-accent shadow-[0_1px_2px_rgba(23,24,39,0.12)]' : 'text-ink-muted hover:text-ink'}`}
    >
      {children}
    </button>
  )
}

function Slider({ id, label, min, max, step, value, display, onChange }: {
  id: string
  label: string
  min: number
  max: number
  step: number
  value: number
  display: string
  onChange: (value: number) => void
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-ink-muted">{label}</label>
        <output htmlFor={id} className="text-xs font-medium text-ink tabular-nums">{display}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.round(next * 100) / 100)))
        }}
        className="block h-8 w-full min-w-0 cursor-pointer accent-[var(--color-accent)]"
      />
    </div>
  )
}

/** Foto: brightness, contrast, saturation and blur, each its own undo step while dragging. */
function ImageAdjustFields({ value, onChange }: { value: ImageAdjust; onChange: (value: ImageAdjust, key: string) => void }) {
  const t = useTranslations('editor.layerEditor')
  const { tone, blur } = ADJUST_LIMITS
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className={LABEL}>{t('adjust.title')}</span>
        <button type="button" onClick={() => onChange(NEUTRAL_ADJUST, 'adjust-reset')} disabled={isNeutralAdjust(value)}
          className="text-xs font-semibold text-accent hover:underline disabled:text-ink-soft disabled:no-underline">{t('adjust.reset')}</button>
      </div>
      {(['brightness', 'contrast', 'saturation'] as const).map((key) => (
        <Slider key={key} id={`image-${key}`} label={t(`adjust.${key}`)} min={tone.min} max={tone.max} step={1}
          value={value[key]} display={signed(value[key])} onChange={(n) => onChange({ ...value, [key]: n }, `adjust-${key}`)} />
      ))}
      <Slider id="image-blur" label={t('adjust.blur')} min={blur.min} max={blur.max} step={1}
        value={value.blur} display={`${value.blur}px`} onChange={(n) => onChange({ ...value, blur: n }, 'adjust-blur')} />
    </div>
  )
}

/**
 * Blur and fade for every layer, glass (blur behind) for closed outlines, and a drop shadow for all but text, which
 * keeps its own soft shadow switch. Each slider drag is one undo step per effect.
 */
function LayerEffects({ layer, onChange }: { layer: Layer; onChange: LayerPanelProps['onChange'] }) {
  const t = useTranslations('editor.designEditor')
  const shadowLabel = useTranslations('editor.layerEditor')('shadow')
  const effects = layer.effects ?? []
  const find = <K extends EffectKind>(kind: K) => effects.find((effect): effect is Extract<Effect, { kind: K }> => effect.kind === kind)
  const set = (kind: EffectKind, next: Effect | null, key?: string) => onChange((current) => {
    const list = withEffect(current.effects ?? [], kind, next)
    const updated = { ...current, effects: list } as Layer
    if (!list.length) delete updated.effects
    return updated
  }, key)
  const closed = layer.kind === 'frame' || (layer.kind === 'shape' && !isLineKind(layer.shape)) || (layer.kind === 'path' && layer.closed)
  const kinds: (keyof typeof EFFECT_DEFAULTS)[] = ['blur', ...(closed ? ['backdropBlur' as const] : []), 'fade', ...(layer.kind === 'text' ? [] : ['shadow' as const])]
  const labels = { blur: t('effectBlur'), backdropBlur: t('effectBackdrop'), fade: t('effectFade'), shadow: shadowLabel }
  const percent = (n: number) => `${Math.round(n * 100)}%`
  const blur = find('blur')
  const backdrop = find('backdropBlur')
  const fade = find('fade')
  const shadow = find('shadow')
  return <div className="min-w-0 space-y-3">
    {kinds.map((kind) => <div key={kind} className="min-w-0 space-y-2">
      <Switch label={labels[kind]} checked={Boolean(find(kind))} onChange={(on) => set(kind, on ? structuredClone(EFFECT_DEFAULTS[kind]) as Effect : null)} />
      {kind === 'blur' && blur && <Slider id="effect-blur" label={t('blurRadius')} min={0} max={EFFECT_LIMITS.blur.max} step={1} value={blur.radius}
        display={`${blur.radius}px`} onChange={(radius) => set('blur', { ...blur, radius }, 'effect-blur')} />}
      {kind === 'backdropBlur' && (backdrop
        ? <Slider id="effect-backdrop" label={t('blurRadius')} min={0} max={EFFECT_LIMITS.blur.max} step={1} value={backdrop.radius}
          display={`${backdrop.radius}px`} onChange={(radius) => set('backdropBlur', { ...backdrop, radius }, 'effect-backdrop')} />
        : <p className="text-[11px] leading-relaxed text-ink-soft">{t('effectBackdropHint')}</p>)}
      {kind === 'fade' && fade && <>
        <div role="group" aria-label={t('fadeDirection')} className="grid grid-cols-5 gap-1">
          {(Object.keys(FADE_DIRECTIONS) as FadeDirection[]).map((direction) => <button key={direction} type="button"
            aria-pressed={fadeDirection(fade) === direction} onClick={() => set('fade', { ...fade, ...FADE_DIRECTIONS[direction] })}
            className="min-h-9 rounded-md border border-hairline px-1 text-[11px] text-ink hover:bg-zinc-50 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">
            {t(`fadeDirections.${direction}`)}</button>)}
        </div>
        {/* start < end always holds: each slider stops 5% short of the other. */}
        <Slider id="effect-fade-start" label={t('fadeStart')} min={0} max={Math.max(0, Math.round(fade.end * 100) - 5)} step={1}
          value={Math.round(fade.start * 100)} display={percent(fade.start)} onChange={(value) => set('fade', { ...fade, start: value / 100 }, 'effect-fade-start')} />
        <Slider id="effect-fade-end" label={t('fadeEnd')} min={Math.min(100, Math.round(fade.start * 100) + 5)} max={100} step={1}
          value={Math.round(fade.end * 100)} display={percent(fade.end)} onChange={(value) => set('fade', { ...fade, end: value / 100 }, 'effect-fade-end')} />
      </>}
      {kind === 'shadow' && shadow && <>
        <Slider id="effect-shadow-blur" label={t('blurRadius')} min={0} max={120} step={1} value={shadow.blur}
          display={`${shadow.blur}px`} onChange={(value) => set('shadow', { ...shadow, blur: value }, 'effect-shadow-blur')} />
        <Slider id="effect-shadow-opacity" label={t('shadowOpacity')} min={0} max={100} step={1} value={Math.round(shadow.opacity * 100)}
          display={percent(shadow.opacity)} onChange={(value) => set('shadow', { ...shadow, opacity: value / 100 }, 'effect-shadow-opacity')} />
      </>}
    </div>)}
  </div>
}

function OpacitySlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const t = useTranslations('editor.layerEditor')
  return (
    <Slider
      id="layer-opacity"
      label={t('opacity')}
      min={LAYER_LIMITS.opacity.min}
      max={LAYER_LIMITS.opacity.max}
      step={0.05}
      value={value}
      display={`${Math.round(value * 100)}%`}
      onChange={onChange}
    />
  )
}

/** Gambar: the owner's own file, or one already in Aset. */
function ImageSource({ title, onBack, onUpload, onLibrary }: { title?: string; onBack: () => void; onUpload: () => void; onLibrary: () => void }) {
  const t = useTranslations('editor.layerEditor')
  const option = 'flex min-h-16 w-full min-w-0 items-center gap-3 rounded-xl border border-hairline bg-white px-3 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft/30 disabled:text-ink-soft'
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label={t('back')} className="-ml-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <p className="text-sm font-semibold">{title ?? t('imageSource')}</p>
      </div>
      <button type="button" onClick={onUpload} className={option}>
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Upload size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{t('uploadDevice')}</span>
          <span className="block text-xs text-ink-muted">{t('uploadDeviceHint')}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-soft" aria-hidden="true" />
      </button>
      <button type="button" onClick={onLibrary} className={option}>
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-ink-muted">
          <ImageIcon size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">{t('fromLibrary')}</span>
          <span className="block text-xs text-ink-muted">{t('fromLibraryHint')}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-soft" aria-hidden="true" />
      </button>
    </div>
  )
}

function OrderButton({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`${CHIP} px-0`}>
      {icon}
    </button>
  )
}

function LibraryPicker({ library, error, onRetry, onBack, onPick }: {
  library: Asset[] | null
  error: string | null
  onRetry: () => void
  onBack: () => void
  onPick: (asset: Asset) => void
}) {
  const t = useTranslations('editor.layerEditor')
  const { source, choose, assets, counts } = useAssetSource(library ?? [])
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <button type="button" onClick={onBack} aria-label={t('back')} className="-ml-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <p className="text-sm font-semibold">{t('pickImage')}</p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error} <button type="button" onClick={onRetry} className="underline">{t('retry')}</button>
        </p>
      ) : !library ? (
        <p role="status" className="flex items-center gap-2 text-sm text-ink-muted">
          <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
          {t('loading')}
        </p>
      ) : library.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('libraryEmpty')}</p>
      ) : (
        <>
          <AssetSourceSwitch source={source} counts={counts} onChoose={choose} />
          {assets.length === 0 && <p className="text-sm text-ink-muted">{t(source === 'ai' ? 'libraryEmptyAi' : 'libraryEmpty')}</p>}
          <ul className="grid grid-cols-3 gap-2">
            {assets.map((asset) => (
              <li key={asset.id}>
                <button
                  type="button"
                  onClick={() => onPick(asset)}
                  aria-label={t('pickThis')}
                  className="block w-full overflow-hidden rounded-lg border-2 border-transparent transition-colors hover:border-accent focus-visible:border-accent"
                >
                  <Thumbnail id={asset.id} src={asset.url} size={256} className="aspect-square w-full bg-zinc-100 object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
