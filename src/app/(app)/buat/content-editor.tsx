'use client'

import { intlLocale } from '@/i18n/locale-config'

import { useLocale, useTranslations } from 'next-intl'

import { ArrowLeft, List, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { GenerationProgress } from './generation-progress'
import { Notice, type NoticeTone } from '@/components/notice'
import { InstagramIcon, ThreadsIcon } from '@/components/platform-icons'
import { PostStatusBadge } from '@/components/post-status-badge'
import { isStorageFull, STORAGE_CLEANUP_HREF, useStorageFull } from '@/components/storage-full'
import type { Asset } from '@/lib/assets'
import { PICTURE_UNREADABLE, type AttachmentRole } from '@/lib/attachment-options'
import { withAttachment } from '@/lib/slide-photos'
import type { BrandColor } from '@/lib/brand-options'
import { aiTemplateCost, contentCost as totalContentCost, formatCreditShare } from '@/lib/billing-options'
import type { BillingCatalog } from '@/lib/billing-catalog-options'
import { CAPTION_MAX_HASHTAGS, CAPTION_MAX_LENGTH, CAPTION_MAX_MENTIONS, inspectCaption } from '@/lib/caption'
import {
  AUTO_PRODUCT,
  type ProductOption,
} from '@/lib/content-options'
import type { TextDensity } from '@/lib/density-options'
import { isDesignStyle } from '@/lib/design-styles'
import type { Slot } from '@/lib/format'
import { ideaRequest } from '@/lib/idea-request'
import type { Idea } from '@/lib/ideas'
import { allPicturesLost } from '@/lib/lost-pictures'
import { carryToMimo, leaveTopic, topicOwner } from '@/lib/mimo-carry'
import type { ContentJob } from '@/lib/content-jobs'
import { IMAGE_FORMATS, isImageFormat, type ImageFormat } from '@/lib/image-options'
import { usePagePaste } from '@/lib/paste'
import { isEditable } from '@/lib/post-status'
import type { PostTikTok } from '@/lib/post-tiktok'
import type { Post, PostMedia } from '@/lib/posts'
import { changedSlides, sameSlides, SLIDE_WISH_MAX, type ChatTarget } from '@/lib/buat-chat-options'
import { scriptHeadline } from '@/lib/script-options'
import { PHOTO_BACK, type PhotoEdit, type PhotoEditGroup } from '@/lib/photo-edit-options'
import type { SlideEdit, SlideVersions } from '@/lib/slide-edit-options'
import { brandTint } from '@/lib/template-brand'
import { AUTO_SLIDES, BOOST_TEMPLATE, type IdeaShape } from '@/lib/template-pick'
import { BoostSourceLink, BoostStory } from './boost-story'
import { Composer } from './composer'
import { CreateBar } from './create-bar'
import { useFirstSlideInSight } from './first-slide'
import { AttachmentQuestion } from './attachment-question'
import { PhotoEdited } from './photo-edit'
import { useImageAttachment, type ImageAttachment } from './image-attachment'
import { LastChange, MimoPanel, MimoSheet, useMimoChat } from './mimo-panel'
import { SlideCards } from './slide-cards'
import { photoPlaces } from './slide-photo-options'
import { SlidePhotoPicker } from './slide-photo-picker'
import { PhotoHelp, usePhotoCallout } from './slide-photo-help'
import { useSlidePhotos } from './use-slide-photos'
import { DeleteDraftButton } from './delete-draft-button'
import { cancelGeneration, type CancelTarget } from './cancel-generation'
import {
  createContentAction,
  deleteSlideAction,
  dismissSlideEditAction,
  editSlideAction,
  restoreSlideVersionAction,
  reopenScriptAction,
  retrySlidesAction,
  retrySlideEditAction,
  retryContentJobAction,
  saveContentAction,
  setIdeaPictureAction,
  startScriptAction,
} from './content-actions'
import { ITEM, MenuPopover, MoreMenu } from './more-menu'
import { PhotoPicker } from './photo-picker'
import { brandedPreview, TemplateCover, TemplateStart } from './template-picker'
import { startTemplateAction } from './template-actions'
import { photoSlotIds } from '@/lib/template-photos'
import { AUTO_STYLE, AUTO_TEMPLATE, chosenTemplate, COPIED_LOOK, designTint, groupReference, keepDesign, rememberTemplate, useEditorDesign, useLastTemplate } from './design-panel'
import { aiTile, DesignDialog, DesignInUse, DesignRow, readyExamples, useUsedName } from './design-picker'
import { useDesignTabs } from './design-tabs'
import { IdeaChoice } from './idea-choice'
import { ConnectLine, StartBar, StartHead, TopicCard } from './start-screen'
import { NEW_CHAT_HREF } from '../mimo/mimo-query'
import { templateSet, type TemplateSet } from '@/content/templates'
import { PlatformDialog, type ThreadsLink } from './platform-dialog'
import { PostMockup, type SlideItem, type SlideView } from './post-mockup'
import { useAcuanData } from './reference-picker'
import { ScheduleButton } from './schedule-button'
import { removeTikTokAction, saveTikTokAction } from './tiktok-actions'
import { TikTokDialog } from './tiktok-dialog'
import { formatScript, isBlankSlide, useScriptText } from './script-text'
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
/** Straight to a carousel: as many slides as Mimo writes for a topic. */
const DIRECT_SLIDES = 5
const AUTOSAVE_MS = 1000
const NO_EDITS: readonly PhotoEditGroup[] = []
/** The ready ideas in the list beside the editor (content-list.tsx). */
const READY_IDEAS_ID = 'ide-siap-pakai'
/** sessionStorage, by post id: how many photo slots of a carousel just made from a template are still empty. */
const EMPTY_PHOTOS_KEY = 'carousely:foto-kosong:'
/** An image attached to a topic, by the post or idea its slides open as: it waits there for Buat carousel. */
const carriedImages = new Map<string, { image: string; role: AttachmentRole | null }>()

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
  /** Photos the AI changed on finished slides, by the slide's image. */
  photoEdits: Readonly<Record<string, PhotoEdit[]>>
  /** What "Ubah dengan AI" offers this account. */
  photoEditGroups: readonly PhotoEditGroup[]
  /** The post goes out as a Reel: its picture is the video's cover and is made in the video editor, so only the caption changes here. */
  /** A Reels post: its video, for the preview. Null for a post of photos. */
  reel: { url: string | null; seconds: number | null } | null
  /** The idea a new post starts from (`?ide=`). */
  idea: Idea | null
  job: ContentJob | null
  account: EditorAccount
  /** The account's text density from Pengaturan, which a new post starts with. */
  defaultDensity: TextDensity
  products: ProductOption[]
  /** The connected Instagram account, whose posts the Acuan panel can add as references; null without one. */
  ownInstagram: string | null
  /** No Instagram account behind this brand yet: nothing can be made, which is said before anything is typed. */
  noInstagram: boolean
  /** The list of drafts stands beside this page from `lg` up. */
  listBeside: boolean
  hasLogo: boolean
  /** The brand kit's colours, which Carousely templates take on. */
  brandColors: BrandColor[]
  /** The brand kit's name, put in templates instead of the demo's. */
  brandName: string
  /** The brand kit's website, for the same. */
  brandWebsite: string | null
  /** What the idea reads as (news, a list, a promo…), for Biar AI pilih; null without an idea. */
  shape: IdeaShape | null
  /** How many messages a free user still has in Mimo Chat (null: no limit to name). */
  mimoLeft: number | null
  /** The conversation with Mimo this idea was picked in. */
  backTo: string | null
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
  /** The TikTok account and this post's choices for it; null while TikTok isn't open to the owner. */
  tiktok: { link: ThreadsLink; name: string | null; post: PostTikTok | null } | null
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
/** Read less than a minute ago. */
const isFresh = (readAt: number) => Date.now() - readAt < 60_000

export function ContentEditor({
  post,
  slides,
  edits,
  versions,
  photoEdits,
  photoEditGroups,
  reel,
  idea,
  job,
  account,
  defaultDensity,
  products,
  ownInstagram,
  noInstagram,
  listBeside,
  hasLogo,
  brandColors,
  brandName,
  brandWebsite,
  shape,
  mimoLeft,
  backTo,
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
  tiktok,
  threadItems,
  threadsEditable,
}: ContentEditorProps) {
  const t = useTranslations('editor.contentEditor')
  const designText = useTranslations('editor.design')
  const layerText = useTranslations('editor.layerEditor')
  const editText = useTranslations('editor.slideEdits')
  const startText = useTranslations('editor.start')
  const mimoText = useTranslations('editor.mimoChat')
  const locale = useLocale()
  const jobError = (error: string | null) => error === PICTURE_UNREADABLE ? mimoText('pictureUnreadable') : error

  const SHORT = t('message1')

  const WAIT = t('message2')

  const FAILED = t('message4')

  const contentCost = (slides: number) => totalContentCost(slides, TASK_CREDITS)
  const router = useRouter()
  const queryClient = useQueryClient()
  const scope = useEditorScope()
  const [requestKey, setRequestKey] = useState('')
  const [threadsFooter, setThreadsFooter] = useState<HTMLElement | null>(null)
  /** A post keeps the day, slot and tab it was opened with. */
  const open = (params: URLSearchParams) => {
    if (day) params.set('tanggal', day)
    if (slotParam) params.set('slot', slotParam)
    if (platform === 'threads') params.set('platform', 'threads')
    window.history.pushState(null, '', `/buat?${params}`)
    router.refresh()
  }
  /** `desain` names a slide to open in Edit desain. */
  const openPost = (id: string, desain?: string) => open(new URLSearchParams({ id, ...(desain && { desain }) }))
  async function showPlatform(next: Platform) {
    if (!(await saveBeforeNavigation())) return
    const params = new URLSearchParams(window.location.search)
    if (next === 'threads') params.set('platform', 'threads')
    else params.delete('platform')
    window.history.replaceState(null, '', `/buat?${params}`)
  }
  const platformRef = useRef<HTMLDialogElement>(null)
  const mimoRef = useRef<HTMLDialogElement>(null)
  const closeMimo = () => mimoRef.current?.close()
  const tiktokRef = useRef<HTMLDialogElement>(null)
  const [tiktokOpened, setTiktokOpened] = useState(0)
  const editable = post === null || isEditable(post)
  const serverMedia = post?.media ?? []

  const [caption, setCaption] = useState(post?.caption ?? '')
  const [media, setMedia] = useState<PostMedia[]>(serverMedia)
  const [library, setLibrary] = useState<Asset[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryError, setLibraryError] = useState<string | null>(null)
  const libraryRequest = useRef<Promise<boolean> | null>(null)
  const libraryLoadedAt = useRef(0)
  const libraryIds = useRef(new Set<string>())
  const [libraryRead, setLibraryRead] = useState(false)
  const [active, setActive] = useState(0)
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
  const [retrying, setRetrying] = useState<string[] | null>(null)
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
  const [format, setFormat] = useState<ImageFormat>('4:5')
  // A new Instagram post shows its Acuan: the panel beside the editor, or a chip on a narrow screen.
  const showAcuan = post === null && platform === 'instagram'
  const lastTemplate = useLastTemplate(scope)
  // Boost FYP: an idea made from a trend opens as a news template (AI's pick) that the worker writes from the article.
  const boost = post === null && Boolean(idea?.trendId)
  const [design, setDesign, changedDesign] = useEditorDesign(boost ? idea?.id : undefined, job?.post_id, idea?.id)
  // A design just brought in (another account, an upload, one of the account's own posts) is the one to follow.
  const acuan = useAcuanData(showAcuan, (_, added) => { if (added) setDesign({ mode: 'ai', style: groupReference(added) }) })
  const groups = acuan.data?.groups ?? null
  const packs = acuan.data?.packs
  const ready = useMemo(() => readyExamples(packs ?? []), [packs])
  const designTabs = useDesignTabs(scope)
  const [designOpen, setDesignOpen] = useState(false)
  // The image that goes along: a template puts it on its cover, Desain AI and a slide change follow it.
  // It stays with an idea until its carousel is made, so it is still here after a reload.
  const pictureOf = post ? null : idea?.id ?? null
  const [carried] = useState(() => carriedImages.get(job?.post_id ?? '') ?? carriedImages.get(idea?.id ?? '') ?? null)
  const attached = useImageAttachment(carried?.image ?? null, {
    stored: pictureOf && idea?.attachment ? `/api/content/idea-picture?id=${pictureOf}` : null,
    role: carried?.role ?? idea?.attachment?.role ?? null,
    onRole: (role) => {
      if (!pictureOf) return
      carriedImages.clear()
      void setIdeaPictureAction({ ideaId: pictureOf, role }).catch(() => FAILED).then((error) => { if (error) setNotice({ tone: 'error', text: error }) })
    },
    onChange: (image, role) => {
      if (!pictureOf) return
      carriedImages.clear()
      void setIdeaPictureAction({ ideaId: pictureOf, image, role }).catch(() => FAILED).then((error) => {
        if (error && !storageFull(error)) setNotice({ tone: 'error', text: error })
      })
    },
  })
  const tint = useMemo(() => brandTint(brandColors), [brandColors])
  // A new Instagram post is drawn from a Carousely template unless the owner chose Desain AI.
  // A picture to copy is the design of every slide, until another one is picked.
  const copying = showAcuan && attached.image !== null && attached.role === 'design'
  const templateMode = showAcuan && design.mode === 'template' && !copying
  // On when the brand has a logo: it is stamped at the place and size of Brand › Logo, the same on every slide.
  const [includeLogo, setIncludeLogo] = useState(hasLogo)
  const pickerRef = useRef<HTMLDialogElement>(null)
  const short = (cost: number) => credits !== null && cost > credits
  const draft = useScriptText(post ? null : idea, defaultDensity, (text) => {
    if (!storageFull(text)) setNotice({ tone: 'error', text: t('message5', { v0: text }) })
  },
    job,
  )
  // Logging in leaves the page and changes the account: what was typed waits under the user alone.
  const keepTopic = useEffectEvent(() => { if (noInstagram && draft.topic.trim()) leaveTopic(topicOwner(scope), draft.topic.trim()) })
  useEffect(() => {
    const keep = () => keepTopic()
    window.addEventListener('pagehide', keep)
    return () => window.removeEventListener('pagehide', keep)
  }, [])
  /** The slides follow what the attached picture is for: shown it has a slide, else no slide names it. */
  const showAttached = (shown: boolean) => {
    if (!draft.slides) return
    const next = withAttachment(draft.slides, shown)
    if (next !== draft.slides) draft.setSlides(next)
  }
  const picture: ImageAttachment = {
    ...attached,
    setRole: (role) => {
      attached.setRole(role)
      showAttached(role === 'show')
    },
    clear: (taken) => {
      attached.clear(taken)
      if (taken === undefined) showAttached(false)
    },
  }
  // Nothing is made while nobody said what the picture is for: each press brings the question into sight.
  const [missed, setMissed] = useState(0)
  const unasked = picture.image !== null && picture.role === null
  const read = post ? null : draft.read
  const script = read && 'script' in read ? read : null
  const scriptError = read && 'error' in read ? read.error : null
  // In Template mode the AI picks the length of a script it still has to write: at most this many slides.
  const newSlides = script?.script.length ?? (templateMode ? AUTO_SLIDES.max : DIRECT_SLIDES)
  const pickTemplate = (choice: typeof design) => boost && choice.slug === AUTO_TEMPLATE && !choice.kind
    ? templateSet(BOOST_TEMPLATE)!
    : chosenTemplate(choice, shape, idea?.title ?? draft.topic, lastTemplate, attached.image !== null && attached.role === 'show')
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
  const failedSlides = slides.filter((slide) => slide.status === 'failed')
  const lost = media.length === 0 && allPicturesLost(slides)
  const returned = lost && Boolean(job?.payload.charge)
  /** A post goes out with the images it has: not before every slide has one. */
  const unmade = jobPending || slides.length === 0 ? null
    : slides.length === 1 ? t('unmadeOne', { number: items.length }) : t('unmadeMany', { count: slides.length })
  const locked = !editable || inProgress || (job?.kind === 'content' && job.status !== 'ready')
  // While photos can be added, the add card follows the last slide. A new post gets it once it has photos, so a
  // picker closed without Selesai can be opened again.
  const canAdd = !reel && (post !== null || media.length > 0) && !locked && !editing && busy === null && items.length < MAX_MEDIA
  const activeIndex = Math.min(active, Math.max(canAdd ? items.length : items.length - 1, 0))
  const current = items[activeIndex]
  const first = media[0]
  const ratio = first ? `${first.width} / ${first.height}` : slides[0]?.format === '1:1' ? '1 / 1' : '4 / 5'
  /** The newest photos of Aset, and the named ones whatever their age; false when they could not be read. */
  async function loadLibrary(named: string[] = []): Promise<boolean> {
    await libraryRequest.current
    const missing = named.filter((id) => !libraryIds.current.has(id))
    if (missing.length === 0 && isFresh(libraryLoadedAt.current)) return true
    setLibraryLoading(true)
    setLibraryError(null)
    const request = (async () => {
      try {
        const response = await fetch(`/api/content/assets${missing.length > 0 ? `?ids=${missing.join()}` : ''}`, { cache: 'no-store' })
        if (!response.ok || response.redirected) throw new Error('library_unavailable')
        const assets: Asset[] = await response.json()
        setLibrary((current) => [...new Map([...current, ...assets].map((asset) => [asset.id, asset])).values()])
        for (const asset of assets) libraryIds.current.add(asset.id)
        libraryLoadedAt.current = Date.now()
        setLibraryRead(true)
        return true
      } catch {
        setLibraryError(t('message6'))
        return false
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

  async function retry(slideIds: string[]) {
    if (retrying !== null) return
    setRetrying(slideIds)
    const error = await retrySlidesAction(slideIds).catch(() => FAILED)
    setRetrying(null)
    if (error && !storageFull(error)) setNotice({ tone: 'error', text: error })
  }

  /** The same words in a Carousely template, at the check before it is made. */
  async function toTemplate(postId: string) {
    if (retrying !== null) return
    setRetrying([])
    const result = await reopenScriptAction(postId).catch(() => ({ error: FAILED }))
    setRetrying(null)
    if ('error' in result) return setNotice({ tone: 'error', text: result.error })
    for (const draft of [postId, result.ideaId]) keepDesign(draft, { ...design, mode: 'template', slug: AUTO_TEMPLATE })
    open(new URLSearchParams({ ide: result.ideaId }))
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

  /** ✨ Pisah ajaib: a slide split before opens the editor at once, a flat one gets the dialog. */
  async function startMagic(assetId: string) {
    if (!post) return
    setNotice(null)
    const current = await slideLayerStateAction({ postId: post.id, assetId }).catch(() => 'none' as const)
    if (current === 'layered') {
      router.refresh()
      await openLayerEditor(assetId)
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

  /** The idea a topic is made from; one typed anew after its script failed is a new idea, as in Lanjut. */
  const ideaOf = (text: string) => idea && (script || text === idea.title) ? idea.id : null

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
      ideaId: ideaOf(text),
      topic: text,
      slug: set.slug,
      original: design.original,
      palette: design.palette,
      density: defaultDensity,
      script: settledScript(),
      pickedBy: design.slug === AUTO_TEMPLATE ? 'ai' : 'user',
      creditsShown: templateCost,
      attachment,
      attachmentRole: picture.role,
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
    if (changedDesign) keepDesign(result.postId, changedDesign)
    openPost(result.postId)
    return true
  }

  /** The same in Desain AI, which draws every slide whole. */
  async function sendDesign(text: string, attachment: string | null): Promise<boolean> {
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
    const look = copying ? AUTO_STYLE : aiTile(design.style, groups)
    const result = await createContentAction({
      requestKey: submissionKey,
      topic,
      slides: newSlides,
      format,
      // A picked style is the whole look, and Otomatis is Carousely's own, so neither follows a reference. A design of
      // the brand's goes by its own id: the one tapped is the one the slides follow.
      referenceId: look.startsWith('ref:') ? look.slice(4) : look.startsWith('pack:') ? look : null,
      // The planner picks the owner's photo for each slide whenever one fits.
      productGroupId: products.length > 0 ? AUTO_PRODUCT : null,
      // The planner picks the pillar itself; a post from an idea keeps the idea's.
      pillarId: idea?.pillarId ?? null,
      includeLogo,
      density: defaultDensity,
      ideaId: ideaOf(text),
      palette: design.palette,
      style: isDesignStyle(look) ? look : null,
      script: settledScript(),
      attachment,
      attachmentRole: picture.role,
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
    if (changedDesign) keepDesign(result.postId, changedDesign)
    openPost(result.postId)
    return true
  }

  const create = async (text: string, attachment: string | null) => {
    if (unasked) {
      setMissed((times) => times + 1)
      return false
    }
    return templateMode ? sendTemplate(text, template, attachment) : sendDesign(text, attachment)
  }

  /** The slides are written, or read from a pasted script, for the owner to check before anything is drawn. */
  async function startScript(text: string, image: string | null): Promise<boolean> {
    if (jobPending || busy !== null || draft.writing) return false
    setNotice(null)
    const carry = (id: string) => {
      if (changedDesign) keepDesign(id, changedDesign)
      carriedImages.clear()
      if (image) carriedImages.set(id, { image, role: picture.role })
    }
    if (idea && script) {
      draft.setSlides(script.script)
      return false
    }
    if (idea && text === idea.title) {
      carry(idea.id)
      await draft.write()
      return false
    }
    setBusy(startText('writing'))
    const result = await startScriptAction({ topic: text, script: script?.script ?? null, attachment: image, attachmentRole: picture.role }).catch(() => ({ error: FAILED }))
    setBusy(null)
    if ('error' in result) {
      if (!storageFull(result.error)) setNotice({ tone: 'error', text: result.error })
      return false
    }
    if ('postId' in result) {
      carry(result.postId)
      openPost(result.postId)
    } else {
      carry(result.ideaId)
      open(new URLSearchParams({ ide: result.ideaId }))
    }
    return false
  }

  // "Cari 10 ide konten" is asked about first, once per text, before anything reaches the AI.
  const [asking, setAsking] = useState<{ way: 'write' | 'direct' | 'threads'; text: string } | null>(null)
  /** Threads' composer waits for the answer to that question. */
  const threadsAnswer = useRef<((go: boolean) => void) | null>(null)
  const keptTopic = useRef('')
  const startLock = useRef(false)
  const topicField = useRef<HTMLTextAreaElement>(null)
  async function startWith(way: 'write' | 'direct') {
    const text = draft.topic.trim()
    if (!text || startLock.current || busy !== null || picture.reading) return
    if (!script && keptTopic.current !== text && ideaRequest(text)) {
      setAsking({ way, text })
      return
    }
    if (unasked) {
      setMissed((times) => times + 1)
      return
    }
    startLock.current = true
    const image = picture.image
    try {
      if (await (way === 'write' ? startScript(text, image) : create(text, image)) && image) picture.clear(image)
    } finally {
      startLock.current = false
    }
  }
  /** The same question for a new chain on Threads; false keeps the text in its composer. */
  async function confirmThreadsTopic(typed: string) {
    const text = typed.trim()
    if (keptTopic.current === text || !ideaRequest(text)) return true
    return new Promise<boolean>((answer) => {
      threadsAnswer.current = answer
      setAsking({ way: 'threads', text })
    })
  }
  const closeQuestion = useCallback((go = false) => {
    setAsking(null)
    threadsAnswer.current?.(go)
    threadsAnswer.current = null
  }, [])
  // The page is kept alive when it is left; a question still open there would block the next one.
  useLayoutEffect(() => () => closeQuestion(), [closeQuestion])

  const share = (cost: number) => formatCreditShare(cost, planCredits, locale)
  const quota = (cost: string) => t('message62', { v0: '≈ ', v1: cost })
  // Photo slots no Aset photo fits are drawn by AI: a template post costs half a Desain AI post of its length.
  const templateCost = aiTemplateCost(newSlides, TASK_CREDITS)
  const createCost = templateMode ? templateCost : contentCost(newSlides)
  // A range while the AI still has to pick how many slides the content needs.
  const createShare = templateMode && !script
    ? t('priceRange', { min: share(aiTemplateCost(AUTO_SLIDES.min, TASK_CREDITS)).replace('%', ''), max: share(createCost) })
    : share(createCost)
  const templateMax = aiTemplateCost(script?.script.length ?? AUTO_SLIDES.max, TASK_CREDITS)
  const aiCost = contentCost(script?.script.length ?? DIRECT_SLIDES)
  // A free user pays in carousels, the same for both.
  const designCosts = trial !== null ? null : {
    ai: share(aiCost),
    template: script ? share(templateMax) : t('priceRange', { min: share(aiTemplateCost(AUTO_SLIDES.min, TASK_CREDITS)).replace('%', ''), max: share(templateMax) }),
    cheaper: templateMax < aiCost,
  }
  const createLabel = trial !== null ? designText(trial > 0 ? 'createTrial' : 'createTrialEmpty', { left: trial }) : designText('create', { cost: quota(createShare) })

  // The steps of a new Instagram post: the topic, its slides to check, and the carousel being made.
  const composing = showAcuan && media.length === 0 && !draft.writing && job?.kind !== 'content'
  const cards = composing ? draft.slides : null
  // The photo of each slide, shown on its card and sent as shown.
  const [rewrites, setRewrites] = useState(0)
  const places = templateMode && cards ? photoPlaces(cards, template) : null
  const slidePhotos = useSlidePhotos({
    slides: cards,
    onChange: draft.setSlides,
    topic: idea?.title ?? '',
    writing: `${job?.post_id}:${rewrites}`,
    library,
    ready: libraryRead,
    onLoad: (ids) => loadLibrary(ids),
    attachment: picture,
    onSaved: (assets) => setLibrary((current) => [...assets, ...current]),
    places,
    edits: templateMode ? NO_EDITS : photoEditGroups,
  })
  const settledScript = () => (script?.script ? slidePhotos.settle(script.script, (slide) => !isBlankSlide(slide)) : null)
  // An attached image nobody can read: back to the topic, where it can be swapped or its text typed.
  const unreadable = job?.status === 'failed' && job.error === PICTURE_UNREADABLE
  // The slides couldn't be written: asked again from where the preview says why.
  const unwritten = composing && !cards && job?.kind === 'script' && !unreadable
  const starting = composing && !cards && !unwritten && !boost

  // Asked again beside the slides for a picture attached there, and then it stays to be changed.
  const [askedHere, setAskedHere] = useState(false)
  if (cards && unasked && !askedHere) setAskedHere(true)
  const callout = usePhotoCallout(scope, cards !== null && busy === null, designOpen || designTabs.explained)
  const { page, noticeScroll } = useFirstSlideInSight(draft.writing, cards !== null)

  const openImage = current?.kind === 'image' ? current.media : null
  const [touched, setTouched] = useState<ChatTarget | null>(null)
  const target = cards && touched && touched.slide < cards.length ? touched : null
  const chat = useMimoChat({
    target,
    picture: reel ? null : picture.image,
    about: post?.id ?? idea?.id ?? 'baru',
    context: () => post
      ? { postId: post.id, caption, assetId: openImage?.assetId ?? null, reel: reel !== null }
      : { ideaId: idea?.id ?? null, slides: draft.slides ?? [], pictureRole: picture.role },
    apply: (answer) => {
      if (!post) {
        if (!answer.slides || !draft.slides) return {}
        draft.setSlides(answer.slides)
        if (changedSlides(draft.slides, answer.slides).size >= answer.slides.length) setRewrites((count) => count + 1)
        return { slides: { before: draft.slides, after: answer.slides } }
      }
      if (answer.caption !== null) {
        setUndo({ before: caption, after: answer.caption })
        change({ caption: answer.caption })
      }
      return {
        ...(answer.caption !== null && { caption: { before: caption, after: answer.caption } }),
        ...(answer.wishes.length > 0 && { wishes: answer.wishes.map((wish) => ({ ...wish, ...(picture.image && { image: true }) })) }),
      }
    },
    handled: storageFull,
  })
  const mimoWorking = chat.asked !== null

  /** What Mimo changed last, marked on the slides while they still read that way. */
  const lastTurn = chat.turns.findLast((turn) => turn.slides)
  const mimoChanged = cards && lastTurn?.slides && sameSlides(cards, lastTurn.slides.after)
    ? changedSlides(lastTurn.slides.before, lastTurn.slides.after) : new Set<number>()

  /** The chat as the panel beside the editor and the phone's sheet show it. */
  const mimoPanel = (sheet: boolean) => post ? (
    <MimoPanel
      trial={trial !== null}
      chat={chat}
      mode={reel ? 'reel' : 'post'}
      blocked={inProgress ? WAIT : busy}
      caption={caption}
      onCaption={(next) => change({ caption: next })}
      attachment={reel ? undefined : picture}
      wish={(wish) => {
        const number = media.findIndex((item) => item.assetId === wish.assetId) + 1
        if (number === 0) return { label: mimoText('wishGone'), disabled: true }
        if (slideEdits.get(wish.assetId)?.status === 'active') return { label: editText('wait'), disabled: true }
        if (short(TASK_CREDITS.slide_edit)) return { label: SHORT, disabled: true }
        if (wish.image && !picture.image) return { label: mimoText('wishImage'), disabled: true }
        return { label: mimoText('wishCost', { number, share: share(TASK_CREDITS.slide_edit) }), disabled: false }
      }}
      onWish={async (turn, index, wish) => {
        setActive(media.findIndex((item) => item.assetId === wish.assetId))
        closeMimo()
        if (!(await reviseSlide(post.id, wish.assetId, wish.instruction, wish.image ? picture.image : null))) return
        chat.wishSent(turn, index)
        if (wish.image && chat.turns[turn].wishes?.every((one, at) => at === index || one.sent)) picture.clear()
      }}
      direct={openImage && !reel && slideEdits.get(openImage.assetId)?.status !== 'active' && !short(TASK_CREDITS.slide_edit) ? {
        label: mimoText('direct', { number: activeIndex + 1, share: share(TASK_CREDITS.slide_edit) }),
        onSend: async (words) => {
          closeMimo()
          chat.clearError()
          if (!(await reviseSlide(post.id, openImage.assetId, words.slice(0, SLIDE_WISH_MAX), picture.image))) return
          chat.setMessage('')
          picture.clear()
        },
      } : null}
      onClose={sheet ? closeMimo : undefined}
    />
  ) : (
    <MimoPanel trial={trial !== null} chat={chat} mode="script" blocked={busy} slides={cards ?? []} attachment={picture} attachmentNote={photoNote} attachmentQuestion={questionOf(true)} photos={slidePhotos} target={target} onUntarget={() => setTouched(null)} onSlides={draft.setSlides} onClose={sheet ? closeMimo : undefined} />
  )

  const designLook = { choice: copying ? { ...design, mode: 'ai' as const, style: COPIED_LOOK } : design, groups, ready, suggested: pickTemplate({ ...design, slug: AUTO_TEMPLATE }), brand: templateBrand }
  const designOptions = (
        <div className="flex flex-wrap items-center gap-2">
          <label className={CHIP}>
            {startText('format')}
            <select value={format} onChange={(event) => isImageFormat(event.target.value) && setFormat(event.target.value)} className={CHIP_SELECT}>
              {Object.keys(IMAGE_FORMATS).map((key) => <option key={key} value={key}>{key === '1:1' ? t('square') : t('portrait')}</option>)}
            </select>
          </label>
          {hasLogo && (
            <label className={CHIP}>
              <input type="checkbox" checked={includeLogo} onChange={(event) => setIncludeLogo(event.target.checked)} className="accent-accent" />
              {startText('logo')}
            </label>
          )}
        </div>
  )
  /** Another design picked while a picture is copied takes its place; only its colours or size leave the picture. */
  const [copiedBefore, setCopiedBefore] = useState<string | null>(null)
  const pickDesign = (patch: Partial<typeof design>) => {
    const { mode, style, ...rest } = patch
    const replaces = mode === 'template' || rest.slug !== undefined || (style !== undefined && style !== COPIED_LOOK)
    if (copying && !replaces) return setDesign(rest)
    if (copying) {
      picture.setRole('read')
      if (mode === 'template') setCopiedBefore(picture.image)
    } else if (mode === 'ai') {
      // Back in Desain AI: the picture it copied before Template was opened, unless a design is picked instead.
      if (!style && copiedBefore && copiedBefore === picture.image && picture.role === 'read') picture.setRole('design')
      setCopiedBefore(null)
    }
    setDesign(style === COPIED_LOOK ? { ...rest, ...(mode && { mode }) } : patch)
  }
  const designProps = { ...designLook, attachedCover: copying ? picture.image : null, acuan, instagramUsername: ownInstagram, tint, options: designOptions, onChange: pickDesign, disabled: busy !== null || mimoWorking, tabs: designTabs, costs: designCosts }
  const designInUse = <DesignInUse {...designLook} choice={design} attached={copying && picture.image ? { cover: picture.image, onRemove: () => picture.setRole('read') } : null} help={cards ? <PhotoHelp /> : undefined} disabled={busy !== null || mimoWorking} onClick={() => { designTabs.opened(copying ? 'ai' : design.mode); setDesignOpen(true) }} />
  const designDialog = composing && (
    <DesignDialog
      {...designProps}
      open={designOpen}
      onClose={() => setDesignOpen(false)}
      extraAction={starting && <TemplateStart brand={templateBrand} onError={storageFull} onCreated={(id, assetIds) => { setDesignOpen(false); openPost(id, assetIds[0]) }} />}
    />
  )
  const attachText = useTranslations('editor.attach')
  // Written from a picture that came along from the topic: only then Mimo has seen it for sure.
  const seen = carried !== null && carried.image === picture.image && job?.kind === 'script' && job.status !== 'failed'
  const photoNote = picture.role === 'show' && templateMode && !photoSlotIds(template.doc).length ? designText('photoNoSlot')
    : [picture.role && attachText(`${picture.role}.name`), seen && attachText('seen')].filter(Boolean).join('. ')
  // Copying the picture takes the place of a design picked by hand: said before it is chosen, not found out after.
  const picked = design.mode === 'template' ? design.slug !== AUTO_TEMPLATE : aiTile(design.style, groups) !== AUTO_STYLE
  const usedName = useUsedName({ ...designLook, choice: design })
  const questionOf = (compact: boolean) => (
    <AttachmentQuestion key={picture.image} role={picture.role} missed={missed} disabled={busy !== null || mimoWorking} replaces={picked ? usedName : null} compact={compact} onRole={picture.setRole} />
  )
  const question = questionOf(false)
  usePagePaste(picture.paste, composing && busy === null && !mimoWorking && (starting || boost || cards !== null))
  const writeCost = TASK_CREDITS.content_script
  // The start of a post from a news story; any other starts with TopicCard.
  const boostBox = (
    <Composer
      placeholder={designText('placeholder')}
      cost={null}
      blocked={scriptError ?? (!script && short(createCost) ? SHORT : null)}
      busyLabel={busy}
      onCancel={submitting ? cancelCurrent : undefined}
      cancelling={cancelling}
      text={draft.topic}
      onTextChange={draft.setTopic}
      format={formatScript}
      canAttach
      picture={picture}
      photoNote={photoNote}
      sendLabel={createLabel}
      onSend={create}
      secondary={trial === null && !short(writeCost) ? { label: startText('writeFirst'), onSend: async () => { await draft.write(); return false } } : undefined}
    >
      {picture.image && question}
      {designInUse}
    </Composer>
  )

  // Without a free carousel left there is nothing to check first; a pasted script only has to be opened.
  const checked = trial === null || trial > 0 || script !== null
  const startBlocked = scriptError ?? (!script && short(checked ? writeCost : createCost) ? SHORT : null)
  const startMain = () => void startWith(checked ? 'write' : 'direct')
  const askMimo = mimoLeft !== 0
  /** To where ideas are found, with the text: a new chat with Mimo, or the ready ideas in the list. */
  function findIdeas(text: string, go: (href: string) => void) {
    if (askMimo) {
      if (text) carryToMimo(scope, text)
      go(NEW_CHAT_HREF)
      return
    }
    if (text) leaveTopic(scope, text)
    const list = document.getElementById(READY_IDEAS_ID)
    if (list?.checkVisibility()) {
      list.scrollIntoView({ block: 'start' })
      list.focus({ preventScroll: true })
    } else go(`/buat?daftar=1#${READY_IDEAS_ID}`)
  }
  const back = backTo && (starting || cards) && (
    <Link href={`/mimo?sesi=${backTo}`} className="-ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-full px-2 text-sm font-medium text-ink-muted transition-colors hover:text-ink">
      <ArrowLeft size={16} aria-hidden="true" />{startText('backToIdeas')}
    </Link>
  )

  const counts = inspectCaption(caption, locale)
  const username = account.username ?? t('message38')
  // Not while an AI request of this tab runs, since actions run one at a time. A slide being revised is no reason: the
  // worker makes it, and a caption saves without the photo list.
  const captionLocked = locked || busy !== null || mimoWorking
  const captionArea = post ? (
    <div data-tour="caption" className="space-y-1">
      <p className="text-[13px] font-semibold text-ink">{username}</p>
      <textarea
        value={caption}
        onChange={(event) => change({ caption: event.target.value })}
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

  // Mimo helps with the slides before they are drawn, and with a finished draft.
  const chatting = platform === 'instagram' && (cards !== null || (post !== null && editable && !(job?.kind === 'content' && job.status !== 'ready')))

  const main = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={page} onScroll={noticeScroll} className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 md:px-8">
        <div className="mx-auto flex max-w-[680px] flex-col gap-4 pb-6">
          <Link href={`/buat?daftar=1${platform === 'threads' ? '&platform=threads' : ''}`} className={`inline-flex min-h-10 items-center gap-1.5 self-start text-sm text-ink-muted ${listBeside ? 'lg:hidden' : 'xl:hidden'}`}>
            {starting ? <><List size={16} aria-hidden="true" />{startText('drafts')}</> : <><ArrowLeft size={16} aria-hidden="true" />{t('message44')}</>}
          </Link>
          {notices}
          {notice && !(starting && notice.tone === 'error') && <Notice tone={notice.tone}>{notice.text}</Notice>}

          <div className={`flex flex-wrap items-center gap-2 ${cards && platform === 'instagram' ? 'max-md:hidden' : ''}`}>
            {post && <MoreMenu post={post} onPlatforms={() => platformRef.current?.showModal()} />}
            <PlatformTabs
              platform={platform}
              onSelect={showPlatform}
              instagramOn={post ? post.instagramEnabled : null}
              threadsOn={post ? Boolean(post.threads?.enabled) : null}
            />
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
                disabled={locked || editing || busy !== null || unmade !== null || (post.instagramEnabled && items.length === 0)}
                reason={unmade}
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
                confirmTopic={confirmThreadsTopic}
                credits={credits}
                planCredits={planCredits}
                writeCost={TASK_CREDITS.threads_write}
                editCost={TASK_CREDITS.threads_edit}
              />
            </>
          ) : starting ? (
            <div className="flex flex-col gap-4 md:pt-2">
              {back}
              <StartHead checked={checked} />
              {noInstagram && <ConnectLine />}
              {unreadable && <Notice tone="warning">{jobError(job.error)}</Notice>}
              <TopicCard
                text={draft.topic}
                onText={(text) => { draft.setTopic(text); picture.clearError() }}
                onSend={startMain}
                format={formatScript}
                busy={busy !== null}
                picture={picture}
                photoNote={photoNote}
                question={question}
                toMimo={askMimo}
                onNoIdea={() => findIdeas(draft.topic.trim(), (href) => router.push(href))}
                field={topicField}
              />
              <DesignRow {...designProps} onAll={() => setDesignOpen(true)} />
              {busy === null && (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={openPicker} className="min-h-10 rounded-full px-3 text-sm font-medium text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
                    {startText('ownImages')}
                  </button>
                </div>
              )}
            </div>
          ) : cards ? (
            <>
              {back}
              <div className="flex items-center gap-3">
                <h2 className="min-w-0 flex-1 text-base font-semibold text-pretty text-ink">{idea?.title}</h2>
                <div className="flex shrink-0 items-center gap-2">
                  {(draft.saveError ?? draft.saveState) && (
                    <span role={draft.saveError ? 'alert' : 'status'} className={`text-xs ${draft.saveError ? 'text-red-700' : 'text-ink-muted'}`}>{draft.saveError ?? draft.saveState}</span>
                  )}
                  <MenuPopover align="right">
                    {(close) => (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={async () => {
                            close()
                            if (await confirmDialog({ title: t('message32'), description: t('message33'), confirmLabel: t('message34'), tone: 'danger' })) void draft.write()
                          }}
                          disabled={busy !== null || mimoWorking || short(writeCost)}
                          title={short(writeCost) ? SHORT : undefined}
                          className={`${ITEM} text-ink hover:bg-zinc-100 disabled:opacity-50`}
                        >
                          {t('message34')}
                        </button>
                        {job?.kind === 'script' && busy === null && !mimoWorking && <DeleteDraftButton menu id={job.post_id} onError={(text) => setNotice({ tone: 'error', text })} />}
                      </>
                    )}
                  </MenuPopover>
                </div>
              </div>
              {job?.status === 'failed' && job.error && <Notice tone="warning">{jobError(job.error)}</Notice>}
              {designInUse}
              {/* On a wide screen Mimo beside the slides asks it, where the picture is. */}
              {picture.image && (picture.role === null || askedHere) && <div className="lg:hidden">{question}</div>}
              <SlideCards callout={callout} photos={slidePhotos} slides={slidePhotos.slides ?? cards} onChange={slidePhotos.change} readOnly={busy !== null || mimoWorking} changed={mimoChanged} before={lastTurn?.slides?.before ?? cards} target={target} onTarget={setTouched} />
            </>
          ) : (
            <>
            {failedSlides.length > 0 && !inProgress && (
              <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="min-w-0 flex-1 basis-56">{t(returned ? 'slidesLost' : 'slidesFailed', { count: failedSlides.length })}</p>
                <button type="button" disabled={retrying !== null} onClick={() => void retry(failedSlides.map((slide) => slide.id))}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-accent px-4 font-semibold text-white transition-colors hover:bg-accent-deep disabled:opacity-60">
                  <RefreshCw size={15} className={retrying ? 'animate-spin' : ''} aria-hidden="true" />
                  {t('retryAll', { count: failedSlides.length })}
                </button>
              </div>
            )}
            <PostMockup
              username={username}
              avatarUrl={account.avatarUrl}
              items={items}
              active={activeIndex}
              onSelect={setActive}
              ratio={ratio}
              remaking={remaking}
              running={retrying ?? []}
              editable={!reel && !locked && !editing && busy === null}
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
              onRetry={(slideId) => void retry([slideId])}
              onDropSlide={(slideId) => void dropSlide(slideId)}
              lost={lost && post ? { returned, onUseTemplate: () => void toTemplate(post.id) } : null}
              onCancelSlide={(slideId) => void cancel('slide', slideId)}
              cancelling={cancelling}
              caption={captionArea}
              onAdd={canAdd ? openPicker : undefined}
              maxSlides={MAX_MEDIA}
              onEditDesign={post && !reel && !locked && busy === null ? (assetId) => void openLayerEditor(assetId) : undefined}
              onMagicLayers={post && !reel && !locked && busy === null ? (assetId) => void startMagic(assetId) : undefined}
              versions={versions}
              onRestore={post && !reel && !locked && !editing && busy === null && !mediaUnsaved
                ? (assetId, targetAssetId) => void restoreVersion(post.id, assetId, targetAssetId) : undefined}
              restoring={restoring}
              below={(item, working) => photoEdits[item.assetId] && (
                <PhotoEdited edits={photoEdits[item.assetId]} image={item.url} cost={trial ? null : share(TASK_CREDITS.slide_edit)}
                  onBack={post && !reel && !locked && !editing && !working && busy === null && !mediaUnsaved
                    ? () => void reviseSlide(post.id, item.assetId, PHOTO_BACK[locale === 'en' ? 'en' : 'id'], null) : undefined} />
              )}
              cover={boost && templateMode && design.slug !== AUTO_TEMPLATE && !draft.writing && job?.kind !== 'content' ? (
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
                    {job.status === 'cancelled' ? t('message53') : jobError(job.error)}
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
                    {job?.status === 'cancelled' ? t('message59') : job?.status === 'failed' ? jobError(job.error) : boost && templateMode ? designText('boostNote') : null}
                    {unwritten && busy === null && (
                      <span className="flex flex-wrap items-center justify-center gap-3">
                        <button type="button" className="underline" onClick={() => void draft.write()}>{t('message36')}</button>
                        {job && <DeleteDraftButton id={job.post_id} onError={(text) => setNotice({ tone: 'error', text })} />}
                      </span>
                    )}
                    {busy === null && (
                      <button
                        type="button"
                        onClick={openPicker}
                        className="rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-zinc-50"
                      >
                        {t('message52')}
                      </button>
                    )}
                  </span>
                )
              }
            />
            </>
          )}
        </div>
      </div>

      {platform === 'threads' ? (
        <div className="shrink-0 px-4 pt-2 pb-3 md:px-8 md:pb-4">
          <div ref={setThreadsFooter} className="mx-auto max-w-[680px]" />
        </div>
      ) : cards ? (
        <CreateBar
          mimo={(
            <>
              <LastChange chat={chat} slides={cards} onSlides={draft.setSlides} disabled={busy !== null} />
              <MimoSheet dialog={mimoRef} className="grow sm:grow-0 lg:hidden">{mimoPanel(true)}</MimoSheet>
            </>
          )}
          picture={picture}
          photoNote={photoNote}
          label={createLabel}
          blocked={scriptError ?? (short(createCost) ? SHORT : null)}
          busyLabel={busy}
          waiting={mimoWorking}
          onCancel={submitting ? cancelCurrent : undefined}
          cancelling={cancelling}
          onCreate={() => void create(idea?.title ?? '', picture.image)}
        />
      ) : starting ? (
        <StartBar
          empty={draft.topic.trim() === ''}
          label={script ? startText('open') : checked ? startText('write') : createLabel}
          onMain={startMain}
          direct={!checked || script || short(createCost) ? null : { cost: trial === null ? quota(createShare) : startText('freeLeft', { left: trial }), onClick: () => void startWith('direct') }}
          checked={checked}
          problem={picture.error ?? startBlocked ?? (notice?.tone === 'error' ? notice.text : null)}
          blocked={startBlocked !== null}
          busyLabel={busy}
          reading={picture.reading}
          onCancel={submitting ? cancelCurrent : undefined}
          cancelling={cancelling}
        />
      ) : composing && boost && !unwritten ? (
        <div className="shrink-0 px-4 pt-2 pb-3 md:px-8 md:pb-4">
          <div className="mx-auto max-w-[680px]">{boostBox}</div>
        </div>
      ) : chatting && (
        <div className="shrink-0 border-t border-hairline bg-white px-4 py-3 lg:hidden">
          <div className="mx-auto max-w-[680px]"><MimoSheet dialog={mimoRef} className="w-full">{mimoPanel(true)}</MimoSheet></div>
        </div>
      )}

      {designDialog}
      {asking && (
        <IdeaChoice
          text={asking.text}
          toMimo={askMimo}
          note={mimoLeft === null ? null : mimoLeft === 0 ? startText('choice.noneLeft') : startText('choice.left', { count: mimoLeft })}
          readyHint={trial !== null ? startText('choice.readyHintFree') : startText('choice.readyHint', { cost: share(TASK_CREDITS.content_ideas) })}
          threads={asking.way === 'threads'}
          onIdeas={() => { closeQuestion(); findIdeas(asking.text, (href) => router.push(href)) }}
          onKeep={() => {
            keptTopic.current = asking.text
            closeQuestion(true)
            if (asking.way !== 'threads') void startWith(asking.way)
          }}
          onClose={() => { closeQuestion(); topicField.current?.focus() }}
        />
      )}
      <SlidePhotoPicker
        picker={slidePhotos.picker}
        library={library}
        loading={libraryLoading}
        error={libraryError}
        onRetry={() => void loadLibrary()}
        onUploaded={(assets) => {
          for (const asset of assets) libraryIds.current.add(asset.id)
          setLibrary((current) => [...assets, ...current])
        }}
      />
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
          tiktok={
            tiktok
              ? {
                  link: tiktok.link,
                  name: tiktok.name,
                  enabled: Boolean(tiktok.post?.enabled),
                  onOpen: () => {
                    setTiktokOpened((count) => count + 1)
                    tiktokRef.current?.showModal()
                  },
                }
              : null
          }
        />
      )}

      {post && tiktok && (
        <TikTokDialog
          dialogRef={tiktokRef}
          content={{ postId: post.id }}
          opened={tiktokOpened}
          link={tiktok.link}
          current={tiktok.post}
          isOut={post.status === 'published'}
          photos={media.map((item) => ({ id: item.assetId, url: item.url }))}
          video={reel}
          caption={caption}
          onSave={(options) => saveTikTokAction(post.id, options, post.status === 'published')}
          onRemove={() => removeTikTokAction(post.id)}
        />
      )}
    </div>
  )
  if (!chatting) return main
  return (
    <div className="flex min-h-0 flex-1">
      {main}
      <aside className="hidden w-80 shrink-0 border-l border-hairline lg:block 2xl:w-96">{mimoPanel(false)}</aside>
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
    { key: 'instagram' as const, label: 'Instagram', icon: <InstagramIcon size={18} />, on: instagramOn },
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
