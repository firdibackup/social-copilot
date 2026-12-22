'use client'

import { intlLocale } from '@/i18n/locale-config'

import { useLocale, useTranslations } from 'next-intl'

import { ArrowLeft, LoaderCircle, RefreshCw, SlidersHorizontal } from 'lucide-react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { InstagramIcon } from '@/components/instagram-icon'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { GenerationProgress } from './generation-progress'
import { Notice, type NoticeTone } from '@/components/notice'
import { PostStatusBadge } from '@/components/post-status-badge'
import { isStorageFull, STORAGE_CLEANUP_HREF, useStorageFull } from '@/components/storage-full'
import { ThreadsIcon } from '@/components/threads-icon'
import type { Asset } from '@/lib/assets'
import type { BrandColor } from '@/lib/brand-options'
import { aiTemplateCost, contentCost as totalContentCost, formatCreditShare } from '@/lib/billing-options'
import type { BillingCatalog } from '@/lib/billing-catalog-options'
import { CAPTION_MAX_HASHTAGS, CAPTION_MAX_LENGTH, CAPTION_MAX_MENTIONS, inspectCaption } from '@/lib/caption'
import {
  AUTO_PRODUCT,
  AUTO_REFERENCE,
  DEFAULT_SLIDES,
  MAX_SLIDES,
  type ProductOption,
} from '@/lib/content-options'
import { DENSITY_ORDER, isTextDensity, type TextDensity } from '@/lib/density-options'
import type { Slot } from '@/lib/format'
import type { Idea } from '@/lib/ideas'
import type { ContentJob } from '@/lib/content-jobs'
import { IMAGE_FORMATS, isImageFormat, type ImageFormat } from '@/lib/image-options'
import { isEditable } from '@/lib/post-status'
import type { Post, PostMedia } from '@/lib/posts'
import { scriptHeadline, splitScriptText } from '@/lib/script-options'
import type { SlideEdit, SlideVersions } from '@/lib/slide-edit-options'
import { brandTint } from '@/lib/template-brand'
import { AUTO_SLIDES, BOOST_TEMPLATE, type IdeaShape } from '@/lib/template-pick'
import { BoostSourceLink, BoostStory } from './boost-story'
import { Composer } from './composer'
import { DeleteDraftButton } from './delete-draft-button'
import { cancelGeneration, type CancelTarget } from './cancel-generation'
import {
  createContentAction,
  deleteSlideAction,
  editCaptionAction,
  dismissSlideEditAction,
  editSlideAction,
  restoreSlideVersionAction,
  retrySlideAction,
  retrySlideEditAction,
  retryContentJobAction,
  saveContentAction,
} from './content-actions'
import { MoreMenu } from './more-menu'
import { PhotoPicker } from './photo-picker'
import { brandedPreview, TemplateCover, TemplateStart } from './template-picker'
import { startTemplateAction } from './template-actions'
import { photoSlotIds } from '@/lib/template-photos'
import { AUTO_TEMPLATE, chosenTemplate, DesignPanel, designTint, rememberTemplate, useEditorDesign, useLastTemplate } from './design-panel'
import { templateSet, type TemplateSet } from '@/content/templates'
import { PlatformDialog, type ThreadsLink } from './platform-dialog'
import { PostMockup, type SlideItem, type SlideView } from './post-mockup'
import { AcuanPoolPanel, useAcuanPool, usePoolSummary } from './acuan-pool-panel'
import { AcuanChip } from './reference-picker'
import { ScheduleButton } from './schedule-button'
import { formatScript, useScriptText } from './script-text'
import { ThreadsEditor, type StoredItem } from './threads-editor'
import { magicLayersAction, slideLayerStateAction } from './layer-actions'
import { MagicLayersDialog, type MagicResult } from './layer-editor-magic'
import { saveBeforeNavigation, useSaveBeforeNavigation } from './use-save-before-navigation'
import { useQueryClient } from '@tanstack/react-query'
import { editorKeys, type EditorDetail } from './editor-query'
import { useEditorScope } from './editor-provider'
import { createSaveQueue } from './save-queue'

// Edit desain brings every font it offers: loaded when it first opens, not with the page.
const LayerEditor = dynamic(() => import('./layer-editor').then((module) => module.LayerEditor), { ssr: false })
const MAX_MEDIA = 10
const AUTOSAVE_MS = 1000
/** sessionStorage, by post id: how many photo slots of a carousel just made from a template are still empty. */
const EMPTY_PHOTOS_KEY = 'carousely:foto-kosong:'
/** Pisah ajaib made ahead takes about a minute; a click while the worker has the slide waits this long for it. */
const AUTO_LAYERS_POLL_MS = 1500
const AUTO_LAYERS_WAIT_MS = 120_000




const CHIP = 'inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-zinc-50 px-2 py-1 text-xs text-ink-muted'
const CHIP_SELECT = 'bg-transparent font-medium text-ink focus:outline-none'
const TOOL_SHADOW = 'shadow-[0_1px_3px_-1px_rgba(0,0,0,0.12)]'

export interface EditorAccount {
  username: string | null
  avatarUrl: string | null
}

/** The tab the editor shows: the Instagram post or its Threads version (`?platform=threads`). */
export type Platform = 'instagram' | 'threads'

interface ContentEditorProps {
  post: Post | null
  /** The post's AI slides whose images aren't in it yet. */
  slides: SlideView[]
  /** The post's revisions: running, failed and not yet dealt with, or just finished. */
  edits: SlideEdit[]
  /** Urungkan and Ulangi of each AI-edited image, by its asset id. */
  versions: Readonly<Record<string, SlideVersions>>
  /** The idea a new post starts from (`?ide=`). */
  idea: Idea | null
  job: ContentJob | null
  account: EditorAccount
  /** The account's text density from Pengaturan, which a new post starts with. */
  defaultDensity: TextDensity
  products: ProductOption[]
  /** The connected Instagram account, whose posts the Acuan panel can add as references; null without one. */
  ownInstagram: string | null
  hasLogo: boolean
  /** The brand kit's colours, which Carousely templates take on. */
  brandColors: BrandColor[]
  /** The brand kit's name, put in templates instead of the demo's. */
  brandName: string
  /** The brand kit's website, for the same. */
  brandWebsite: string | null
  /** What the idea reads as (news, a list, a promo…), for Biar AI pilih; null without an idea. */
  shape: IdeaShape | null
  /** The news story behind a Boost FYP idea; null for any other, or once the story is gone (7 days). */
  story: EditorDetail['story'] | null
  /** Credits left in the period; null when they couldn't be read (the server still checks). */
  credits: number | null
  /** Free credits left on the trial; null for a paying user. */
  trial: number | null
  /** The plan's credits per period, which costs are shown as a share of. */
  planCredits: number
  rates: BillingCatalog['rates']
  slot: Slot
  /** The next empty posting slots for the Jadwalkan dialog, earliest first. */
  queue: Slot[]
  /** The day picked in Kalender (`?tanggal=`), kept in the URL while the new post is made. */
  day: string | null
  /** The slot picked in Kalender (`?slot=`), kept the same way. */
  slotParam: string | null
  /** The page's messages about the post, above the toolbar. */
  notices: ReactNode
  platform: Platform
  /** The Threads account the post would go to. */
  threadsAccount: { link: ThreadsLink; username: string | null }
  /** The post's stored Threads chain; empty while it follows the caption. */
  threadItems: StoredItem[]
  /** The Threads chain can still change: the post is the owner's and nothing of it is on Threads yet. */
  threadsEditable: boolean
}

const toMedia = (asset: Asset, position: number): PostMedia => ({
  assetId: asset.id,
  position,
  url: asset.url,
  width: asset.width,
  height: asset.height,
})

/**
 * Buat's editor. Without a post it is the start of one: a topic in the composer becomes a caption and slides. With
 * a post it shows the feed preview; the composer then edits the active slide or the caption, and everything the
 * owner types is saved by itself.
 */
export function ContentEditor({
  post,
  slides,
  edits,
  versions,
  idea,
  job,
  account,
  defaultDensity,
  products,
  ownInstagram,
  hasLogo,
  brandColors,
  brandName,
  brandWebsite,
  shape,
  story,
  credits,
  trial,
  planCredits,
  rates: TASK_CREDITS,
  slot,
  queue,
  day,
  slotParam,
  notices,
  platform,
  threadsAccount,
  threadItems,
  threadsEditable,
}: ContentEditorProps) {
  const t = useTranslations('editor.contentEditor')
  const designText = useTranslations('editor.design')
  const kindText = useTranslations('editor.templates.kinds')
  const densityText = useTranslations('editor.density')
  const layerText = useTranslations('editor.layerEditor')
  const editText = useTranslations('editor.slideEdits')
  const locale = useLocale()

  const SHORT = t('message1')

  const WAIT = t('message2')

  const LOCKED = t('message3')

  const FAILED = t('message4')

  const contentCost = (slides: number) => totalContentCost(slides, TASK_CREDITS)
  const router = useRouter()
  const queryClient = useQueryClient()
  const scope = useEditorScope()
  const [requestKey, setRequestKey] = useState('')
  const [threadsFooter, setThreadsFooter] = useState<HTMLElement | null>(null)
  /** A post keeps the day, slot and tab it was opened with; `desain` names a slide to open in Edit desain. */
  const openPost = (id: string, desain?: string) => {
    const params = new URLSearchParams({ id })
    if (desain) params.set('desain', desain)
    if (day) params.set('tanggal', day)
    if (slotParam) params.set('slot', slotParam)
    if (platform === 'threads') params.set('platform', 'threads')
    window.history.pushState(null, '', `/buat?${params}`)
    router.refresh()
  }
  async function showPlatform(next: Platform) {
    if (!(await saveBeforeNavigation())) return
    const params = new URLSearchParams(window.location.search)
    if (next === 'threads') params.set('platform', 'threads')
    else params.delete('platform')
    window.history.replaceState(null, '', `/buat?${params}`)
  }
  const platformRef = useRef<HTMLDialogElement>(null)
  const editable = post === null || isEditable(post)
  const serverMedia = post?.media ?? []

  const [caption, setCaption] = useState(post?.caption ?? '')
  const [media, setMedia] = useState<PostMedia[]>(serverMedia)
  const [library, setLibrary] = useState<Asset[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const libraryRequest = useRef<Promise<void> | null>(null)
  const libraryLoadedAt = useRef(0)
  const [active, setActive] = useState(0)
  const [target, setTarget] = useState<'slide' | 'caption'>('slide')
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(null)
  const postId = post?.id
  // A carousel just made from a template says once how many of its photo slots are still empty.
  const emptyPhotos = job?.status === 'ready' ? (job.payload.result?.emptyPhotos ?? 0) : 0
  // A Boost FYP carousel says once that its "Menurut kami" slide is the AI's draft of an opinion, to check first.
  const opinionSlide = job?.status === 'ready' ? (job.payload.result?.opinionSlide ?? 0) : 0
  useEffect(() => {
    if (!postId || (emptyPhotos < 1 && opinionSlide < 1)) return
    const key = `${EMPTY_PHOTOS_KEY}${postId}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      // Storage blocked: the notice may show again on the next visit.
    }
    const text = [opinionSlide > 0 ? designText('boostOpinion', { slide: opinionSlide }) : '',
      emptyPhotos > 0 ? designText('photoEmpty', { count: emptyPhotos }) : ''].filter(Boolean).join(' ')
    const timer = setTimeout(() => setNotice({ tone: 'warning', text }))
    return () => clearTimeout(timer)
  }, [postId, emptyPhotos, opinionSlide, designText])
  const storageFull = useStorageFull()
  const [busy, setBusy] = useState<string | null>(null)
  const [remaking, setRemaking] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [editOperation, setEditOperation] = useState<string | null>(null)
  const cancelledEdit = useRef<string | null>(null)
  const cancelSubmission = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const [retrying, setRetrying] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [savedVersion, setSavedVersion] = useState(0)
  // Photo changes apart from the caption: the photo list is sent only when the owner changed it, since an older one
  // would drop the image a revision puts in meanwhile.
  const [mediaVersion, setMediaVersion] = useState(0)
  const [savedMediaVersion, setSavedMediaVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // Offered back while the caption is still exactly what the AI put there.
  const [undo, setUndo] = useState<{ before: string; after: string } | null>(null)
  const [slideCount, setSlideCount] = useState(DEFAULT_SLIDES)
  const [format, setFormat] = useState<ImageFormat>('4:5')
  // A new Instagram post shows its Acuan: the panel beside the editor, or a chip on a narrow screen.
  const showAcuan = post === null && platform === 'instagram'
  const acuanPool = useAcuanPool(scope, showAcuan)
  const acuanSummary = usePoolSummary(acuanPool)
  const acuanProps = { pool: acuanPool, instagramUsername: ownInstagram, labelCredits: TASK_CREDITS.reference_labels }
  const lastTemplate = useLastTemplate(scope)
  // Boost FYP: an idea made from a trend opens as a news template (AI's pick) that the worker writes from the article.
  const boost = post === null && Boolean(idea?.trendId)
  const [design, setDesign] = useEditorDesign(boost ? idea?.id : undefined)
  // Whether the composer holds an image: a template puts it on its cover.
  const [hasAttachment, setHasAttachment] = useState(false)
  const tint = useMemo(() => brandTint(brandColors), [brandColors])
  // A new Instagram post is drawn from a Carousely template unless the owner chose Desain AI.
  const templateMode = showAcuan && design.mode === 'template'
  const [density, setDensity] = useState<TextDensity>(defaultDensity)
  // On when the brand has a logo: it is stamped at the place and size of Brand › Logo, the same on every slide.
  const [includeLogo, setIncludeLogo] = useState(hasLogo)
  const pickerRef = useRef<HTMLDialogElement>(null)
  const short = (cost: number) => credits !== null && cost > credits
  // The trial covers only a new carousel: scripts, edits and captions open the upgrade dialog from the server's answer.
  // A Boost idea's script is written by the worker from the whole article, not here from the summary.
  const draft = useScriptText(post ? null : idea, trial === null && !short(TASK_CREDITS.content_script) && !boost, density, (text) => {
    if (!storageFull(text)) setNotice({ tone: 'error', text: t('message5', { v0: text }) })
  },
    job,
  )
  const read = post ? null : draft.read
  const script = read && 'script' in read ? read : null
  const scriptError = read && 'error' in read ? read.error : null
  // In Template mode the AI picks the length of a script it still has to write: at most this many slides.
  const newSlides = script?.script.length ?? (templateMode ? AUTO_SLIDES.max : slideCount)
  const pickTemplate = (choice: typeof design) => boost && choice.slug === AUTO_TEMPLATE && !choice.kind
    ? templateSet(BOOST_TEMPLATE)!
    : chosenTemplate(choice, shape, idea?.title ?? draft.text, lastTemplate, hasAttachment)
  const template = pickTemplate(design)
  const templateTint = designTint(design, tint)
  const owner = useMemo(() => ({ handle: account.username ?? '', brand: brandName, website: brandWebsite }), [account.username, brandName, brandWebsite])
  const templateBrand = useMemo(() => ({ tint: templateTint, owner }), [templateTint, owner])

  const unsaved = version !== savedVersion
  const mediaUnsaved = mediaVersion !== savedMediaVersion

  // A refresh brings what the server has now (a finished slide, an edited one). Typing not saved yet wins.
  const serverKey = `${serverMedia.map((item) => `${item.assetId}:${item.url}`).join(',')}|${post?.caption ?? ''}`
  const [seenKey, setSeenKey] = useState(serverKey)
  if (serverKey !== seenKey) {
    setSeenKey(serverKey)
    if (!mediaUnsaved) setMedia(serverMedia)
    if (!unsaved) setCaption(post?.caption ?? '')
  }

  // The revision this tab just sent shows at once, until the server lists it. The worker makes it either way.
  const [sent, setSent] = useState<SlideEdit | null>(null)
  if (sent && edits.some((edit) => edit.id === sent.id)) setSent(null)
  const [retryingEdit, setRetryingEdit] = useState<string | null>(null)
  const slideEdits = new Map<string, SlideEdit>()
  for (const edit of sent ? [...edits, sent] : edits) {
    if (edit.status === 'ready') continue
    const shown: SlideEdit = edit.id === retryingEdit ? { ...edit, status: 'active' } : edit
    if (shown.status === 'active' || slideEdits.get(edit.assetId)?.status !== 'active') slideEdits.set(edit.assetId, shown)
  }
  const editing = [...slideEdits.values()].some((edit) => edit.status === 'active')
  // Says so once when a revision seen running has landed.
  const runningIds = edits.filter((edit) => edit.status === 'active').map((edit) => edit.id).join(',')
  const [seenRunning, setSeenRunning] = useState(runningIds)
  if (runningIds !== seenRunning) {
    setSeenRunning(runningIds)
    const landed = edits.find((edit) => edit.status === 'ready' && seenRunning.split(',').includes(edit.id))
    const number = serverMedia.findIndex((item) => item.assetId === landed?.resultAssetId) + 1
    if (landed && number > 0) setNotice({ tone: 'success', text: editText('done', { n: number }) })
  }

  const items: SlideItem[] = [
    ...media.map((item): SlideItem => ({ kind: 'image', key: item.assetId, media: item })),
    ...slides.map((slide): SlideItem => ({ kind: 'slide', key: slide.id, slide })),
  ]
  const jobPending = job?.status === 'pending' || job?.status === 'running'
  const inProgress = jobPending || slides.some((slide) => slide.status === 'pending' || slide.status === 'generating')
  const locked = !editable || inProgress || (job?.kind === 'content' && job.status !== 'ready')
  // While photos can be added, the add card follows the last slide. A new post gets it once it has photos, so a
  // picker closed without Selesai can be opened again.
  const canAdd = (post !== null || media.length > 0) && !locked && !editing && busy === null && items.length < MAX_MEDIA
  const activeIndex = Math.min(active, Math.max(canAdd ? items.length : items.length - 1, 0))
  const current = items[activeIndex]
  const first = media[0]
  const ratio = first ? `${first.width} / ${first.height}` : slides[0]?.format === '1:1' ? '1 / 1' : '4 / 5'
  function loadLibrary(): Promise<void> {
    if (libraryRequest.current) return libraryRequest.current
    if (Date.now() - libraryLoadedAt.current < 60_000) return Promise.resolve()
    setLibraryLoading(true)
    setLibraryError(null)
    const request = (async () => {
      try {
        const response = await fetch('/api/content/assets', { cache: 'no-store' })
        if (!response.ok || response.redirected) throw new Error('library_unavailable')
        const assets: Asset[] = await response.json()
        setLibrary((current) => [...new Map([...current, ...assets].map((asset) => [asset.id, asset])).values()])
        libraryLoadedAt.current = Date.now()
      } catch {
        setLibraryError(t('message6'))
      } finally {
        setLibraryLoading(false)
        libraryRequest.current = null
      }
    })()
    libraryRequest.current = request
    return request
  }
  const openPicker = () => {
    pickerRef.current?.showModal()
    void loadLibrary()
  }

  async function cancel(target: CancelTarget, id?: string) {
    const postId = job?.post_id ?? post?.id
    if (!postId || cancelling) return
    setCancelling(true)
    const result = await cancelGeneration(postId, target, id, locale)
    setCancelling(false)
    if (result.error) setNotice({ tone: 'error', text: result.error })
    else {
      if (target === 'edit' && result.cancelled) {
        cancelledEdit.current = id ?? null
        setSent((current) => (current?.id === id ? null : current))
      }
      setNotice({ tone: 'success', text: result.cancelled
        ? target === 'edit' && id !== editOperation ? editText('cancelled') : t('message7')
        : t('message8') })
      router.refresh()
    }
  }

  function cancelCurrent() {
    if (submitting) {
      cancelSubmission.current = true
      setCancelling(true)
    } else if (editOperation) void cancel('edit', editOperation)
    else if (jobPending) void cancel('content')
  }

  async function retry(slideId: string) {
    setRetrying(slideId)
    const error = await retrySlideAction(slideId).catch(() => FAILED)
    setRetrying(null)
    if (error && !storageFull(error)) setNotice({ tone: 'error', text: error })
  }

  // A send the connection dropped may have arrived: the same request again carries the same id, so it is made once.
  const unanswered = useRef<{ key: string; id: string } | null>(null)

  /** Queues a slide's revision; true once the worker has it, so the composer is free for the next slide. */
  async function reviseSlide(postId: string, assetId: string, instruction: string, attachment: string | null): Promise<boolean> {
    setNotice(null)
    if (!(await flush())) return false
    const key = JSON.stringify([assetId, instruction, attachment])
    const id = unanswered.current?.key === key ? unanswered.current.id : crypto.randomUUID()
    unanswered.current = { key, id }
    setSent({ id, assetId, resultAssetId: null, status: 'active', errorCode: null, instruction, createdAt: new Date().toISOString() })
    let error: string | null
    try {
      error = await editSlideAction({ postId, assetId, instruction, attachment, operationId: id })
      unanswered.current = null
    } catch {
      error = FAILED
    }
    if (error === null) return true
    setSent(null)
    router.refresh()
    if (cancelledEdit.current !== id && !storageFull(error)) setNotice({ tone: 'error', text: error })
    return false
  }

  async function retryEdit(id: string) {
    if (retryingEdit !== null) return
    setNotice(null)
    setRetryingEdit(id)
    const error = await retrySlideEditAction(id).catch(() => FAILED)
    setRetryingEdit(null)
    if (error === null) return
    router.refresh()
    if (!storageFull(error)) setNotice({ tone: 'error', text: error })
  }

  const [restoring, setRestoring] = useState(false)
  /** Urungkan or Ulangi: puts the slide's other AI version back in its place, free and at once. */
  async function restoreVersion(postId: string, assetId: string, targetAssetId: string) {
    if (restoring) return
    setNotice(null)
    setRestoring(true)
    try {
      if (!(await flush())) return
      const error = await restoreSlideVersionAction({ postId, assetId, targetAssetId }).catch(() => FAILED)
      if (error) setNotice({ tone: 'error', text: error })
      router.refresh()
    } finally {
      setRestoring(false)
    }
  }

  async function dismissEdit(id: string) {
    const error = await dismissSlideEditAction(id).catch(() => FAILED)
    if (error) setNotice({ tone: 'error', text: error })
  }

  const [enqueueSave] = useState(createSaveQueue)
  const persist = (upTo: number) => enqueueSave(upTo, () => saveSnapshot(upTo))
  async function saveSnapshot(upTo: number): Promise<boolean> {
    if (!post) return true
    setSaving(true)
    const result = await saveContentAction({
      postId: post.id,
      caption,
      ...(mediaUnsaved && { assetIds: media.map((item) => item.assetId) }),
    }).catch(() => ({ error: FAILED }))
    setSaving(false)
    if ('error' in result) {
      setSaveError(result.error)
      return false
    }
    setSaveError(null)
    setSavedVersion((saved) => Math.max(saved, upTo))
    if (mediaUnsaved) setSavedMediaVersion((saved) => Math.max(saved, mediaVersion))
    // Cancel old reads before publishing the saved value, so an in-flight response cannot undo it.
    await queryClient.cancelQueries({ queryKey: editorKeys.detail(scope, post.id) })
    queryClient.setQueryData<EditorDetail>(editorKeys.detail(scope, post.id), (current) => current?.post ? {
      ...current, post: { ...current.post, caption, ...(mediaUnsaved && { media, mediaCount: media.length }) },
    } : current)
    return true
  }

  const autosave = useEffectEvent((upTo: number) => {
    if (upTo > savedVersion) void persist(upTo)
  })
  useEffect(() => {
    if (version === 0) return
    const timer = setTimeout(() => autosave(version), AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [version])

  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  /** Saves now what is still waiting for the autosave, before a request that reads the post. */
  const flush = () => (unsaved ? persist(version) : Promise.resolve(true))
  useSaveBeforeNavigation(flush)

  function change(next: { caption?: string; media?: PostMedia[] }) {
    if (next.caption !== undefined) setCaption(next.caption)
    if (next.media) {
      setMedia(next.media)
      setMediaVersion((value) => value + 1)
    }
    if (post) setVersion((value) => value + 1)
  }

  function selectSlide(index: number) {
    setActive(index)
    setTarget('slide')
  }

  function movePhoto(index: number, offset: -1 | 1) {
    if (index < 0 || index >= media.length || index + offset < 0 || index + offset >= media.length) return
    const next = [...media]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    change({ media: next })
    setActive(index + offset)
  }

  function togglePhoto(asset: Asset) {
    if (media.some((item) => item.assetId === asset.id)) {
      change({ media: media.filter((item) => item.assetId !== asset.id) })
    } else if (media.length + slides.length < MAX_MEDIA) {
      change({ media: [...media, toMedia(asset, media.length)] })
    }
  }

  function addUploaded(assets: Asset[]) {
    setLibrary((current) => [...assets, ...current])
    const room = Math.max(0, MAX_MEDIA - media.length - slides.length)
    change({ media: [...media, ...assets.slice(0, room).map((asset, index) => toMedia(asset, media.length + index))] })
  }

  /** Photos picked without a post yet become a new draft. */
  async function pickerDone() {
    if (post || media.length === 0) return
    setBusy(t('message9'))
    const result = await saveContentAction({ postId: null, caption: '', assetIds: media.map((item) => item.assetId) }).catch(
      () => ({ error: FAILED }),
    )
    if ('error' in result) {
      setBusy(null)
      setNotice({ tone: 'error', text: result.error })
    } else {
      openPost(result.postId)
    }
  }

  // Edit desain and ✨ Lapisan ajaib work on one image slide, by asset id (the slide's number is for the title).
  const [layerSlide, setLayerSlide] = useState<string | null>(null)
  const [magicSlide, setMagicSlide] = useState<string | null>(null)
  // The slide number Pisah ajaib waits on while the worker still splits it; bumping the ref cancels the wait.
  const [magicWait, setMagicWait] = useState<number | null>(null)
  const magicWaitRef = useRef(0)
  const slideOf = (assetId: string | null) => {
    const index = media.findIndex((item) => item.assetId === assetId)
    return index < 0 ? null : { media: media[index], number: index + 1 }
  }
  // A slide a template just made: Edit desain opens on it once the post lists it. A new draft names it in the URL
  // (`?desain=`), which outlives the remount, or the reload, that opening the new post brings.
  const desainParam = useSearchParams().get('desain')
  const [pendingSlide, setPendingSlide] = useState<string | null>(post ? desainParam : null)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (!layerSlide || params.get('desain') !== layerSlide) return
    params.delete('desain')
    window.history.replaceState(null, '', `/buat?${params}`)
  }, [layerSlide])
  if (pendingSlide && media.some((item) => item.assetId === pendingSlide)) {
    setPendingSlide(null)
    setLayerSlide(pendingSlide)
  }
  const layerTarget = slideOf(layerSlide)
  const magicTarget = slideOf(magicSlide)

  async function openLayerEditor(assetId: string) {
    setNotice(null)
    // The editor replaces this slide on Simpan: the post's own edits go first.
    if (await flush()) setLayerSlide(assetId)
  }

  /**
   * ✨ Pisah ajaib: a new AI slide is split ahead by the worker, so this mostly opens the editor at once; while the
   * worker still has the slide it waits for it (about a minute at most), and a flat slide gets the dialog.
   */
  async function startMagic(assetId: string) {
    if (!post) return
    setNotice(null)
    const state = () => slideLayerStateAction({ postId: post.id, assetId }).catch(() => 'none' as const)
    let current = await state()
    if (current === 'preparing') {
      // A visible, cancellable wait of its own: the post's busy lock would disable every button with no sign why.
      const wait = ++magicWaitRef.current
      setMagicWait(slideOf(assetId)?.number ?? 1)
      for (let waited = 0; current === 'preparing' && waited < AUTO_LAYERS_WAIT_MS; waited += AUTO_LAYERS_POLL_MS) {
        await new Promise((done) => window.setTimeout(done, AUTO_LAYERS_POLL_MS))
        if (magicWaitRef.current !== wait) return
        current = await state()
      }
      if (magicWaitRef.current !== wait) return
      setMagicWait(null)
    }
    if (current === 'layered') {
      router.refresh()
      await openLayerEditor(assetId)
    } else if (current === 'preparing') {
      setNotice({ tone: 'error', text: layerText('autoSlow') })
    } else {
      setMagicSlide(assetId)
    }
  }

  async function runMagic(splitObject: boolean): Promise<MagicResult> {
    if (!post || !magicTarget) return { error: null }
    if (!(await flush())) return { error: saveError ?? FAILED }
    const { assetId } = magicTarget.media
    const operationId = crypto.randomUUID()
    setBusy(layerText('magicBusy', { slide: magicTarget.number }))
    setRemaking(true)
    setEditOperation(operationId)
    const result = await magicLayersAction({ postId: post.id, assetId, operationId, splitObject }).catch(() => ({ error: FAILED }))
    setBusy(null)
    setRemaking(false)
    setEditOperation(null)
    if (cancelledEdit.current === operationId) {
      router.refresh()
      return { error: null }
    }
    if ('error' in result) return storageFull(result.error) ? { error: null } : { error: result.error }
    if (result.notice) setNotice({ tone: 'success', text: result.notice })
    setMagicSlide(null)
    router.refresh()
    setLayerSlide(assetId)
    return { ok: true }
  }

  async function dropSlide(slideId: string) {
    const error = await deleteSlideAction(slideId).catch(() => FAILED)
    if (error) setNotice({ tone: 'error', text: error })
  }

  /**
   * Buat in Template mode: the draft and its job are saved, then the worker writes the script when there is none,
   * fills the template and draws its photos, so the owner may leave. A typed topic becomes an idea first.
   */
  async function sendTemplate(text: string, set: TemplateSet, attachment: string | null): Promise<boolean> {
    if (jobPending || busy !== null) return false
    const submissionKey = requestKey || crypto.randomUUID()
    setRequestKey(submissionKey)
    setNotice(null)
    cancelSubmission.current = false
    setSubmitting(true)
    setBusy(t('message13'))
    const result = await startTemplateAction({
      requestKey: submissionKey,
      ideaId: idea?.id ?? null,
      topic: text,
      slug: set.slug,
      original: design.original,
      palette: design.palette,
      density,
      script: script?.script ?? null,
      pickedBy: design.slug === AUTO_TEMPLATE ? 'ai' : 'user',
      creditsShown: templateCost,
      attachment,
    }).catch(() => ({ error: FAILED }))
    setSubmitting(false)
    if ('error' in result) {
      setCancelling(false)
      setBusy(null)
      if (!storageFull(result.error)) setNotice({ tone: 'error', text: result.error })
      return false
    }
    rememberTemplate(scope, set.slug)
    if (cancelSubmission.current) {
      const cancelled = await cancelGeneration(result.postId, 'content', undefined, locale)
      setCancelling(false)
      setBusy(null)
      if (cancelled.error) {
        setNotice({ tone: 'error', text: cancelled.error })
        openPost(result.postId)
        return false
      }
    }
    openPost(result.postId)
    return true
  }

  let composer: {
    placeholder: string
    cost: number
    blocked: string | null
    send: (text: string, attachment: string | null) => Promise<boolean>
  }

  // Photo slots no Aset photo fits are drawn by AI: a template post costs half a Desain AI post of its length.
  const templateCost = aiTemplateCost(newSlides, TASK_CREDITS)
  if (!post && templateMode) {
    const cost = templateCost
    composer = {
      placeholder: designText('placeholder'),
      cost,
      blocked: job?.status === 'failed' || job?.status === 'cancelled' ? t('message11') : scriptError ?? (short(cost) ? SHORT : null),
      send: (text, attachment) => sendTemplate(text, template, attachment),
    }
  } else if (!post) {
    const cost = contentCost(newSlides)
    composer = {
      placeholder: t('message10'),
      cost,
      blocked: job?.status === 'failed' || job?.status === 'cancelled' ? t('message11') : scriptError ?? (short(cost) ? SHORT : null),
      send: async (text, attachment) => {
        if (jobPending) return false
        const submissionKey = requestKey || crypto.randomUUID()
        setRequestKey(submissionKey)
        setNotice(null)
        cancelSubmission.current = false
        setSubmitting(true)
        setBusy(script ? t('message12') : t('message13'))
        // The slides follow the account's references, or the design style's examples when it has none; a specific
        // design or footage comes as an attached image. A script keeps each slide's text as written.
        const topic = script
          ? [idea?.title, script.intro].filter(Boolean).join('\n\n') || scriptHeadline(script.script[0])
          : text
        const result = await createContentAction({
          requestKey: submissionKey,
          topic,
          slides: newSlides,
          format,
          // One entry of the pool; before the panel loaded, the server picks the starting Acuan.
          referenceId: (acuanPool.next() ?? AUTO_REFERENCE) || null,
          // The planner picks the owner's photo for each slide whenever one fits.
          productGroupId: products.length > 0 ? AUTO_PRODUCT : null,
          // The planner picks the pillar itself; a post from an idea keeps the idea's.
          pillarId: idea?.pillarId ?? null,
          includeLogo,
          density,
          ideaId: idea?.id ?? null,
          palette: design.palette,
          script: script?.script ?? null,
          attachment,
        }).catch(() => ({ error: FAILED }))
        setSubmitting(false)
        if ('error' in result) {
          setCancelling(false)
          setBusy(null)
          if (!storageFull(result.error)) setNotice({ tone: 'error', text: result.error })
          return false
        }
        if (cancelSubmission.current) {
          const cancelled = await cancelGeneration(result.postId, 'content', undefined, locale)
          setCancelling(false)
          setBusy(null)
          if (cancelled.error) {
            setNotice({ tone: 'error', text: cancelled.error })
            openPost(result.postId)
            return false
          }
        }
        openPost(result.postId)
        return true
      },
    }
  } else if (target === 'caption') {
    const cost = TASK_CREDITS.caption_edit
    composer = {
      placeholder: t('message14'),
      cost,
      blocked: !editable ? LOCKED : inProgress ? WAIT : short(cost) ? SHORT : null,
      send: async (instruction) => {
        setNotice(null)
        setBusy(t('message15'))
        const result = await editCaptionAction({ caption, instruction }).catch(() => ({ error: FAILED }))
        setBusy(null)
        if ('error' in result) {
          if (!storageFull(result.error)) setNotice({ tone: 'error', text: result.error })
          return false
        }
        setUndo({ before: caption, after: result.caption })
        change({ caption: result.caption })
        return true
      },
    }
  } else {
    const cost = TASK_CREDITS.slide_edit
    const image = current?.kind === 'image' ? current.media : null
    const revising = image !== null && slideEdits.get(image.assetId)?.status === 'active'
    const number = activeIndex + 1
    composer = {
      placeholder: image ? t('message16', { v0: number }) : t('message17'),
      cost,
      blocked: !editable
        ? LOCKED
        : inProgress
          ? WAIT
          : !image
            ? items.length === 0
              ? t('message18')
              : current
                ? t('message19')
                : t('message20')
            : revising
              ? editText('wait')
              : short(cost)
                ? SHORT
                : null,
      send: async (instruction, attachment) => {
        return image ? reviseSlide(post.id, image.assetId, instruction, attachment) : false
      },
    }
  }

  // A script's slides are counted from its lines, also while one of them is too long to be made.
  const scriptSlides = read ? (splitScriptText(draft.text)?.slides.length ?? null) : null

  /** Another slide count for a script: the AI fits the text into it, since cutting slides off would lose the points. */
  async function resizeScript(count: number) {
    if (count === scriptSlides) return
    if (short(TASK_CREDITS.content_script)) return setNotice({ tone: 'error', text: SHORT })
    if (await confirmDialog({
      title: t('resizeTitle', { count }),
      description: t('resizeText', { count, share: formatCreditShare(TASK_CREDITS.content_script, planCredits, locale) }),
      confirmLabel: t('resizeConfirm'),
    })) await draft.write(count)
  }

  const designPanel = (
    <DesignPanel
      choice={design}
      onChange={setDesign}
      tint={tint}
      owner={owner}
      suggested={pickTemplate({ ...design, slug: AUTO_TEMPLATE })}
      acuan={<AcuanPoolPanel {...acuanProps} />}
      disabled={busy !== null}
    />
  )

  const options = !post ? (
    <>
      {read && !idea ? (
        <span className={CHIP} title={t('message22')}>
           {t('message23')} <span className="font-medium text-ink">{script ? (script.script.length === 1 ? 'Single post' : t('message24', { v0: script.script.length })) : t('message25')}</span>
        </span>
      ) : !read && templateMode ? null : (
        <label className={CHIP} title={read ? t('resizeHint') : undefined}>
          Slide
          <select
            value={scriptSlides ?? slideCount}
            onChange={(event) => {
              const count = Number(event.target.value)
              if (scriptSlides === null) setSlideCount(count)
              else void resizeScript(count)
            }}
            disabled={read !== null && (draft.writing || busy !== null)}
            className={CHIP_SELECT}
          >
            {Array.from({ length: Math.max(MAX_SLIDES, scriptSlides ?? 0) }, (_, index) => index + 1).map((count) => (
              <option key={count} value={count} disabled={count > MAX_SLIDES}>
                {count === 1 ? '1 · Single post' : `${count} · Carousel`}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={CHIP}>
        Format
        <select
          value={format}
          onChange={(event) => isImageFormat(event.target.value) && setFormat(event.target.value)}
          className={CHIP_SELECT}
        >
          {Object.keys(IMAGE_FORMATS).map((key) => (
            <option key={key} value={key}>
              {key === '1:1' ? t('square') : t('portrait')}
            </option>
          ))}
        </select>
      </label>
      <AcuanChip label={designText('chip')} summary={design.mode === 'ai' ? `${designText('ai.label')} · ${acuanSummary}` : designText('chipTemplate', { name: design.slug === AUTO_TEMPLATE ? (design.kind ? `${designText('auto')} · ${kindText(design.kind)}` : designText('auto')) : template.name[locale === 'en' ? 'en' : 'id'] })} className="lg:hidden" tour="desain" summaryTour={design.mode === 'template' ? 'desain-template' : undefined}>{designPanel}</AcuanChip>
      <label
        data-tour="kepadatan"
        className={CHIP}
        title={
          script
            ? t('message29')
            : t('message30')
        }
      >
         {t('message31')} <select
          value={density}
          onChange={(event) => isTextDensity(event.target.value) && setDensity(event.target.value)}
          className={CHIP_SELECT}
        >
          {DENSITY_ORDER.map((key) => (
            <option key={key} value={key}>
              {densityText(`${key}.label`)}
            </option>
          ))}
        </select>
      </label>
      {hasLogo && !templateMode && (
        <label data-tour="logo" className={CHIP}>
          <input type="checkbox" checked={includeLogo} onChange={(event) => setIncludeLogo(event.target.checked)} className="accent-accent" />
          Logo
        </label>
      )}
      {idea && (
        <span className="ml-auto flex items-center gap-2">
          {(draft.saveError ?? draft.saveState) && (
            <span role={draft.saveError ? 'alert' : 'status'} className={`text-xs ${draft.saveError ? 'text-red-700' : 'text-ink-soft'}`}>
              {draft.saveError ?? draft.saveState}
            </span>
          )}
          <button
            type="button"
            onClick={async () => {
              if (!read || await confirmDialog({
                title: t('message32'),
                description: t('message33'),
                confirmLabel: t('message34'),
                tone: 'danger',
              })) void draft.write()
            }}
            disabled={draft.writing || busy !== null || short(TASK_CREDITS.content_script)}
            title={
              short(TASK_CREDITS.content_script)
                ? SHORT
                : t('message35', { v0: formatCreditShare(TASK_CREDITS.content_script, planCredits, locale) })
            }
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft disabled:text-ink-soft disabled:hover:bg-transparent"
          >
            {draft.writing ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
              {job?.status === 'failed' || job?.status === 'cancelled' ? t('message36') : read ? t('message34') : t('message36')}
          </button>
        </span>
      )}
    </>
  ) : editable ? (
    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      <span className="flex items-center gap-1">
         {t('message37')} <TargetButton active={target === 'slide'} onClick={() => setTarget('slide')}>
          {current ? `Slide ${activeIndex + 1}` : 'Slide'}
        </TargetButton>
        <TargetButton active={target === 'caption'} onClick={() => setTarget('caption')}>
          Caption
        </TargetButton>
      </span>
    </div>
  ) : null

  const counts = inspectCaption(caption, locale)
  const composerCost = post
    ? (target === 'caption' ? TASK_CREDITS.caption_edit : TASK_CREDITS.slide_edit)
    : templateMode ? templateCost : contentCost(newSlides)
  // What sending costs: a range while the AI still has to pick how many slides the content needs.
  const share = (cost: number) => formatCreditShare(cost, planCredits, locale)
  const composerShare = !post && templateMode && !script
    ? t('priceRange', { min: share(aiTemplateCost(AUTO_SLIDES.min, TASK_CREDITS)).replace('%', ''), max: share(composerCost) })
    : share(composerCost)
  const username = account.username ?? t('message38')
  // Not while an AI request of this tab runs, since actions run one at a time. A slide being revised is no reason: the
  // worker makes it, and a caption saves without the photo list.
  const captionLocked = locked || busy !== null
  const captionArea = post ? (
    <div data-tour="caption" className="space-y-1">
      <p className="text-[13px] font-semibold text-ink">{username}</p>
      <textarea
        value={caption}
        onChange={(event) => change({ caption: event.target.value })}
        onFocus={() => setTarget('caption')}
        readOnly={captionLocked}
        aria-label="Caption"
        placeholder={captionLocked ? '' : t('message39')}
        className="block w-full resize-none border-0 bg-transparent p-0 text-[13px] leading-relaxed text-ink [field-sizing:content] placeholder:text-ink-soft read-only:text-ink-muted focus:outline-none"
      />
      <p className="flex flex-wrap gap-x-3 text-[11px] text-ink-muted">
        <Count value={counts.length} max={CAPTION_MAX_LENGTH} label={t('message40')} />
        <Count value={counts.hashtags} max={CAPTION_MAX_HASHTAGS} label="hashtag" />
        <Count value={counts.mentions} max={CAPTION_MAX_MENTIONS} label="mention" />
      </p>
      {undo && caption === undo.after && !captionLocked && (
        <p className="text-xs text-ink-muted">
           {t('message41')}{' '}
          <button
            type="button"
            onClick={() => {
              change({ caption: undo.before })
              setUndo(null)
            }}
            className="font-medium text-ink underline"
          >
             {t('message42')} </button>
        </p>
      )}
    </div>
  ) : boost && story && templateMode ? (
    <div className="space-y-1 text-[13px] text-ink-muted">
      <p>{designText('boostNote')}</p>
      {/* A chosen template covers the story above; its source stays in sight here. */}
      {design.slug !== AUTO_TEMPLATE && <BoostSourceLink story={story} />}
    </div>
  ) : (
    <p className="text-[13px] text-ink-muted">{t('message43')}</p>
  )

  const main = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 md:px-8">
        <div className="mx-auto flex max-w-[680px] flex-col gap-4 pb-6">
          <Link href="/buat" className="inline-flex items-center gap-1 text-sm text-ink-muted md:hidden">
            <ArrowLeft size={16} aria-hidden="true" />
             {t('message44')} </Link>
          {notices}
          {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
          {magicWait !== null && (
            <div role="status" className="flex items-center gap-3 rounded-lg border border-hairline bg-white px-4 py-3 text-sm text-ink">
              <LoaderCircle size={18} className="shrink-0 animate-spin text-accent" aria-hidden="true" />
              <span className="flex-1">{layerText('autoBusy', { slide: magicWait })}</span>
              <button
                type="button"
                onClick={() => { magicWaitRef.current++; setMagicWait(null) }}
                className="min-h-11 rounded-lg px-3 font-medium text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink"
              >
                {layerText('autoCancel')}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {post && <MoreMenu post={post} onPlatforms={() => platformRef.current?.showModal()} />}
            <PlatformTabs
              platform={platform}
              onSelect={showPlatform}
              instagramOn={post ? post.instagramEnabled : null}
              threadsOn={post ? Boolean(post.threads?.enabled) : null}
            />
            {post && (
              <button
                data-tour="pilih-platform"
                type="button"
                onClick={() => platformRef.current?.showModal()}
                aria-label={t('message45')}
                title={t('message45')}
                className={`flex size-10 items-center justify-center rounded-xl border border-hairline bg-white text-ink transition-transform hover:scale-105 ${TOOL_SHADOW}`}
              >
                <SlidersHorizontal size={17} aria-hidden="true" />
              </button>
            )}
            {post && <PostStatusBadge status={post.status} />}
            {(inProgress || remaking) && (
              <CancelGenerationButton pending={cancelling} label={remaking ? t('message46') : jobPending ? t('message47') : t('message48')}
                onClick={() => editOperation ? void cancel('edit', editOperation) : void cancel(jobPending ? 'content' : 'images')} />
            )}
            {post && editable && <SaveStatus saving={saving} unsaved={unsaved} error={saveError} />}
            {post && editable && (
              <ScheduleButton
                post={post}
                caption={caption}
                assetIds={media.map((item) => item.assetId)}
                slot={slot}
                queue={queue}
                disabled={locked || editing || busy !== null || (post.instagramEnabled && items.length === 0)}
              />
            )}
          </div>

          {platform === 'threads' ? (
            <>
              {post && !post.threads?.enabled && (
                <Notice tone="warning">
                   {t('message49')}{' '}
                  <button type="button" onClick={() => platformRef.current?.showModal()} className="font-medium underline">
                     {t('message45')} </button>
                </Notice>
              )}
              <ThreadsEditor
                postId={post?.id ?? null}
                storedItems={threadItems}
                caption={caption}
                media={media}
                canFollowCaption={post !== null && post.instagramEnabled}
                username={threadsAccount.username ?? username}
                avatarUrl={account.avatarUrl}
                library={library}
                libraryLoading={libraryLoading}
                libraryError={libraryError}
                onLoadLibrary={() => void loadLibrary()}
                onUploaded={(assets) => setLibrary((current) => [...assets, ...current])}
                editable={threadsEditable}
                onCreated={openPost}
                composerSlot={threadsFooter}
                credits={credits}
                planCredits={planCredits}
                writeCost={TASK_CREDITS.threads_write}
                editCost={TASK_CREDITS.threads_edit}
              />
            </>
          ) : (
          <PostMockup
            username={username}
            avatarUrl={account.avatarUrl}
            items={items}
            active={activeIndex}
            onSelect={selectSlide}
            ratio={ratio}
            remaking={remaking}
            running={retrying}
            editable={!locked && !editing && busy === null}
            edits={slideEdits}
            onCancelEdit={(id) => void cancel('edit', id)}
            onRetryEdit={(id) => void retryEdit(id)}
            onDismissEdit={(id) => void dismissEdit(id)}
            onRemove={(assetId) => {
              const next = media.filter((item) => item.assetId !== assetId)
              change({ media: next })
              // Stay on a slide rather than land on the add card when the last photo goes.
              setActive((index) => Math.min(index, Math.max(next.length + slides.length - 1, 0)))
            }}
            onMove={movePhoto}
            onRetry={(slideId) => retrying === null && void retry(slideId)}
            onDropSlide={(slideId) => void dropSlide(slideId)}
            onCancelSlide={(slideId) => void cancel('slide', slideId)}
            cancelling={cancelling}
            caption={captionArea}
            onAdd={canAdd ? openPicker : undefined}
            maxSlides={MAX_MEDIA}
            onEditDesign={post && !locked && busy === null ? (assetId) => void openLayerEditor(assetId) : undefined}
            onMagicLayers={post && !locked && busy === null ? (assetId) => void startMagic(assetId) : undefined}
            versions={versions}
            onRestore={post && !locked && !editing && busy === null && !mediaUnsaved
              ? (assetId, targetAssetId) => void restoreVersion(post.id, assetId, targetAssetId) : undefined}
            restoring={restoring}
            cover={!post && templateMode && design.slug !== AUTO_TEMPLATE && !draft.writing && job?.kind !== 'content' ? (
              <TemplateCover key={template.slug} doc={brandedPreview(template, templateBrand)} name={template.name[locale === 'en' ? 'en' : 'id']}
                onRemove={() => setDesign({ slug: AUTO_TEMPLATE })} />
            ) : boost && story && templateMode && !script && !job && !draft.writing ? (
              <BoostStory story={story} />
            ) : undefined}
            empty={
              job?.kind === 'content' && jobPending ? (
                <GenerationProgress phase="writing" footer={t('message50')} />
              ) : !post && draft.writing ? (
                <GenerationProgress
                  phase="writing"
                  footer={
                    <span className="flex flex-col items-start gap-1.5">
                       {t('message51')} {busy === null && (
                        <button type="button" onClick={openPicker} className="font-semibold text-mint-ink underline underline-offset-2 hover:text-ink">
                           {t('message52')} </button>
                      )}
                    </span>
                  }
                />
              ) : job?.kind === 'content' && job.status !== 'ready' ? (
                <span role="status" className="flex flex-col items-center gap-3">
                  {job.status === 'cancelled' ? t('message53') : job.error}
                  {(job.status === 'failed' || job.status === 'cancelled') && (
                    <span className="flex flex-wrap items-center justify-center gap-3">
                    {isStorageFull(job.error) && (
                      <Link href={STORAGE_CLEANUP_HREF} className="font-medium text-accent underline underline-offset-2 hover:text-accent-deep">
                         {t('message54')} </Link>
                    )}
                    <button type="button" className="underline" onClick={async () => {
                      const error = await retryContentJobAction(job.post_id)
                      if (error && !storageFull(error)) setNotice({ tone: 'error', text: error })
                    }}>{job.status === 'cancelled' ? t('message55') : t('message56')}</button>
                    {job.status === 'cancelled' && <DeleteDraftButton id={job.post_id} onError={(text) => setNotice({ tone: 'error', text })} />}
                    </span>
                  )}
                </span>
              ) : post ? (
                t('message57')
              ) : (
                <span className="flex flex-col items-center gap-3">
                  {draft.writing
                    ? t('message58')
                    : job?.status === 'cancelled'
                      ? t('message59')
                    : job?.status === 'failed'
                      ? job.error
                    : script
                      ? t('message60', { v0: script.script.length })
                      : templateMode ? (boost ? designText('boostNote') : null) : t('message61', { v0: slideCount })}
                  {(job?.status === 'cancelled' || (job?.kind === 'script' && job.status === 'ready' && busy === null)) && (
                    <DeleteDraftButton id={job.post_id} onError={(text) => setNotice({ tone: 'error', text })} />
                  )}
                  {busy === null && (
                    <span className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={openPicker}
                        className="rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-zinc-50"
                      >
                         {t('message52')} </button>
                      {platform === 'instagram' && !templateMode && <TemplateStart brand={templateBrand} onError={storageFull} onCreated={(postId, assetIds) => {
                        openPost(postId, assetIds[0])
                      }} />}
                    </span>
                  )}
                </span>
              )
            }
          />
          )}
        </div>
      </div>

      {/* Each platform keeps its AI box at the same fixed editor footer. */}
      {platform === 'threads' ? (
        <div className="shrink-0 px-4 pt-2 pb-3 md:px-8 md:pb-4">
          <div ref={setThreadsFooter} className="mx-auto max-w-[680px]" />
        </div>
      ) : !(job?.kind === 'content' && job.status !== 'ready') && (
        <div className="shrink-0 px-4 pt-2 pb-3 md:px-8 md:pb-4">
          <div className="mx-auto max-w-[680px]">
            <Composer
              placeholder={composer.placeholder}
              cost={trial !== null ? t('trialCost', { left: trial }) : t('message62', { v0: post ? '' : '≈ ', v1: composerShare })}
              sendLabel={post ? undefined : trial !== null ? designText('createTrial', { left: trial }) : designText('create', { cost: t('message62', { v0: '≈ ', v1: composerShare }) })}
              blocked={composer.blocked}
              busyLabel={busy ?? (draft.writing ? t('message63') : null)}
              onCancel={submitting || editOperation || jobPending ? cancelCurrent : undefined}
              cancelling={cancelling}
              text={post ? undefined : draft.text}
              onTextChange={post ? undefined : draft.setText}
              readOnly={draft.writing}
              format={post ? undefined : formatScript}
              canAttach={!post || target === 'slide'}
              onAttachChange={setHasAttachment}
              photoNote={!templateMode ? undefined : designText(photoSlotIds(template.doc).length ? 'photoCover' : 'photoNoSlot')}
              onSend={composer.send}
            >
              {options}
            </Composer>
          </div>
        </div>
      )}

      <PhotoPicker
        dialogRef={pickerRef}
        library={library}
        loading={libraryLoading}
        error={libraryError}
        onRetry={() => void loadLibrary()}
        selected={media.map((item) => item.assetId)}
        max={MAX_MEDIA - slides.length}
        onToggle={togglePhoto}
        onUploaded={addUploaded}
        onDone={() => void pickerDone()}
      />

      {post && magicTarget && (
        <MagicLayersDialog
          key={magicTarget.media.assetId}
          slide={magicTarget.number}
          rate={TASK_CREDITS.magic_layers}
          planCredits={planCredits}
          credits={credits}
          trial={trial}
          onRun={runMagic}
          onCancelRun={() => editOperation && void cancel('edit', editOperation)}
          cancelling={cancelling}
          onClose={() => setMagicSlide(null)}
        />
      )}

      {post && layerTarget && (
        <LayerEditor
          key={layerTarget.media.assetId}
          postId={post.id}
          media={layerTarget.media}
          slide={layerTarget.number}
          slides={media}
          onSlideChange={setLayerSlide}
          onSlidesAdded={(assetIds) => {
            router.refresh()
            setPendingSlide(assetIds[0])
          }}
          onSlideMove={editable && !editing ? movePhoto : undefined}
          onFlush={flush}
          onClose={() => setLayerSlide(null)}
          billing={{ rate: TASK_CREDITS.magic_layers, planCredits, credits, trial }}
          brand={templateBrand}
          onMagicLayers={() => {
            setLayerSlide(null)
            void startMagic(layerTarget.media.assetId)
          }}
        />
      )}

      {post && (
        <PlatformDialog
          key={`${post.instagramEnabled}-${Boolean(post.threads?.enabled)}-${Boolean(post.story?.enabled)}`}
          dialogRef={platformRef}
          postId={post.id}
          instagram={{
            enabled: post.instagramEnabled,
            username: account.username,
            locked: !isEditable(post),
          }}
          threads={{
            enabled: Boolean(post.threads?.enabled),
            username: threadsAccount.username,
            link: threadsAccount.link,
            locked: post.threads?.status === 'publishing' || post.threads?.status === 'published',
          }}
          story={{
            enabled: Boolean(post.story?.enabled),
            locked:
              post.isLocked ||
              post.status === 'publishing' ||
              post.status === 'published' ||
              post.story?.status === 'publishing' ||
              post.story?.status === 'published',
          }}
        />
      )}
    </div>
  )
  if (!showAcuan) return main
  return (
    <div className="flex min-h-0 flex-1">
      {main}
      <aside aria-label={designText('title')} className="hidden w-80 shrink-0 overflow-y-auto border-l border-hairline bg-zinc-50/60 p-4 [scrollbar-width:thin] lg:block">
        {designPanel}
      </aside>
    </div>
  )
}

interface PlatformTabsProps {
  platform: Platform
  onSelect: (platform: Platform) => void
  /** Whether the post goes there; null for a new post. */
  instagramOn: boolean | null
  threadsOn: boolean | null
}

/** Which version the editor shows. A dot marks the platforms the post goes to. */
function PlatformTabs({ platform, onSelect, instagramOn, threadsOn }: PlatformTabsProps) {
  const t = useTranslations('editor.contentEditor')

  const tabs = [
    { key: 'instagram' as const, label: 'Instagram', icon: <InstagramIcon width={18} height={18} />, on: instagramOn },
    { key: 'threads' as const, label: 'Threads', icon: <ThreadsIcon size={18} />, on: threadsOn },
  ]
  return (
    <div data-tour="platform" role="tablist" aria-label="Platform" className={`inline-flex h-10 items-center gap-0.5 rounded-xl border border-hairline bg-white p-1 ${TOOL_SHADOW}`}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={platform === tab.key}
          onClick={() => onSelect(tab.key)}
          title={tab.on === false ? t('message64', { v0: tab.label }) : tab.label}
          className={`relative inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium transition-colors ${platform === tab.key ? 'bg-zinc-100 text-ink' : 'text-ink-muted hover:text-ink'}`}
        >
          {tab.icon}
          {tab.label}
          {tab.on && <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-accent" />}
        </button>
      ))}
    </div>
  )
}

function TargetButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-md px-2 py-0.5 font-medium transition-colors ${active ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-zinc-100'}`}
    >
      {children}
    </button>
  )
}

function SaveStatus({ saving, unsaved, error }: { saving: boolean; unsaved: boolean; error: string | null }) {
  const t = useTranslations('editor.contentEditor')

  if (error) {
    return (
      <span role="alert" className="text-xs text-red-700">
        {error}
      </span>
    )
  }
  return (
    <span role="status" className="text-xs text-ink-muted">
      {saving ? t('message65') : unsaved ? t('message66') : t('message67')}
    </span>
  )
}

function Count({ value, max, label }: { value: number; max: number; label: string }) {
  const locale = useLocale()
  return (
    <span className={value > max ? 'font-medium text-red-600' : undefined}>
      {value.toLocaleString(intlLocale(locale))}/{max.toLocaleString(intlLocale(locale))} {label}
    </span>
  )
}
