import { createTranslator } from 'use-intl/core'
import type { AnalyticsDigest } from './analytics-insights'
import type { Locale } from '@/i18n/locale-config'
import idMessages from '../../messages/id/mimo.json'
import enMessages from '../../messages/en/mimo.json'

const optionsTranslator = (locale: Locale = 'id') => createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'options' })

/** Mimo, the AI copilot chat: what the server and the page share. Pure, so tests and the browser can use it. */
import type { ContentStrategy } from './strategy-options'
import type { ScheduleRef } from './chat-schedule-options'
import type { AutoDmRuleInput } from './auto-dm-rules'
import type { ScriptSlide } from './script-check'
import type { IdeaAttachment } from './attachment-options'
import { aiTemplateCost, contentCost, TASK_CREDITS } from './billing-options'
import type { BillingCatalog } from './billing-catalog-options'
import { AUTO_PRODUCT, AUTO_REFERENCE, BRAND_TEXT_LIMITS, isPackReference, truncate } from './content-basics'

const DESIGN_RULES_MAX_LENGTH = BRAND_TEXT_LIMITS.designRules
import { wibDateKey } from './format'
import { isTextDensity, type TextDensity } from './density-options'
import { isUuid } from './params'
import { palettePreset } from './brand-presets'
import { AUTO_SLIDES } from './template-pick'

/**
 * Mimo costs no credits; these cap it per WIB day through the atomic `sigap_daily_usage` counter. A script it
 * writes still costs `content_script` credits like one written in Buat.
 */
export const DAILY_LIMITS = { chat: 100, deep_search: 10 } as const
export type LimitedTask = keyof typeof DAILY_LIMITS

export const limitMessage = (task: LimitedTask, locale: Locale = 'id') =>
  optionsTranslator(locale)(`limit_${task}`, { count: DAILY_LIMITS[task] })

export const LIMIT_MESSAGES: Record<LimitedTask, string> = {
  chat: limitMessage('chat'),
  deep_search: limitMessage('deep_search'),
}

/** 00:00 WIB of the day `now` falls in: where today's limits start counting. */
export const wibDayStart = (now: Date) => new Date(`${wibDateKey(now)}T00:00:00+07:00`)

export const MESSAGE_MAX_LENGTH = 4_000
export const SESSION_TITLE_MAX_LENGTH = 60
/** Each attachment, checked in the browser before upload and again on the server. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
/**
 * At most one PDF. The browser shrinks images to 1080 px JPEGs first; Next's proxy buffer is explicitly 16 MB, so
 * even three server-allowed 5 MB attachments plus multipart overhead reach this route intact.
 */
export const MAX_ATTACHMENTS = 3
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp'

export type AttachmentKind = 'image' | 'pdf'

/** What kind of file it is, or why it can't go along. */
export function checkAttachment(file: { name: string; type: string; size: number }, locale: Locale = 'id'): { kind: AttachmentKind } | { error: string } {
  const t = optionsTranslator(locale)
  const pdf = file.type === 'application/pdf' || (file.type === '' && file.name.toLowerCase().endsWith('.pdf'))
  if (!pdf && !IMAGE_TYPES.includes(file.type)) return { error: t('fileType', { name: file.name }) }
  if (file.size > MAX_FILE_BYTES) return { error: t('fileSize', { name: file.name }) }
  if (file.size === 0) return { error: t('emptyFile', { name: file.name }) }
  return { kind: pdf ? 'pdf' : 'image' }
}

/** Why this set of attachments can't go together, or null. */
export function attachmentsProblem(kinds: AttachmentKind[], locale: Locale = 'id'): string | null {
  const t = optionsTranslator(locale)
  if (kinds.length > MAX_ATTACHMENTS) return t('attachmentLimit', { count: MAX_ATTACHMENTS })
  if (kinds.filter((kind) => kind === 'pdf').length > 1) return t('onePdf')
  return null
}

/**
 * An ilike pattern for a topic: its words in order, anything between. Only letters and digits get through, so it is
 * safe inside a PostgREST `or()` filter, where commas, dots and brackets mean something. Null for no words.
 */
export function searchPattern(query: string): string | null {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1)
    .slice(0, 6)
  return words.length > 0 ? `%${words.join('%')}%` : null
}

/** What stays of a PDF in the history: its name only, never its text. */
export const pdfPlaceholder = (name: string) => `[PDF: ${name}]`

/** The first message, on one line and cut short. No AI request just for a title. */
export function sessionTitle(message: string, fallback: string, locale: Locale = 'id'): string {
  const t = optionsTranslator(locale)
  const line = message.replace(/\s+/g, ' ').trim() || fallback.trim()
  if (!line) return t('newChat')
  const cut = truncate(line, SESSION_TITLE_MAX_LENGTH)
  return cut.length < line.length ? `${cut.trimEnd()}…` : cut
}

/**
 * The rolling summary. The model gets the summary plus every message after it; once 40 are waiting, the oldest 20
 * are folded into the summary in the background, so it sees 20–39 messages verbatim and never loses one between.
 */
export const SUMMARY_BATCH = 20
export const HISTORY_WINDOW = 20
/** The most messages ever sent verbatim, should summaries keep failing. */
export const HISTORY_MAX = HISTORY_WINDOW + SUMMARY_BATCH

/** The messages (by position, oldest first) to fold into the summary now, or null when it isn't time yet. */
export function summaryBatch(total: number, summarizedCount: number): { from: number; to: number } | null {
  if (total - summarizedCount < HISTORY_WINDOW + SUMMARY_BATCH) return null
  return { from: summarizedCount, to: summarizedCount + SUMMARY_BATCH - 1 }
}

/** The positions of the messages the model gets verbatim. */
export function historyRange(total: number, summarizedCount: number): { from: number; to: number } | null {
  const from = Math.max(Math.min(summarizedCount, total), total - HISTORY_MAX)
  return from < total ? { from, to: total - 1 } : null
}

// What a message shows beside its text. Stored in chat_messages.parts, so a reload shows the same cards.

export interface SourceLink {
  title: string
  url: string
}

export interface CompetitorView {
  username: string
  name: string
  bio: string
  followers: number | null
  postsCount: number | null
  verified: boolean
  /** Signed CDN link that expires: live-response only, stripped before persistence and logging. */
  avatar: string | null
  recentPosts: {
    caption: string
    likes: number | null
    comments: number | null
    /** ISO time. */
    postedAt: string | null
    url: string | null
  }[]
}

export interface ScriptItem {
  ideaId: string
  title: string
  script: ScriptSlide[]
  /** Saved as an idea in Buat until the owner throws it away. */
  state: 'saved' | 'discarded'
}

export interface StatusItem {
  kind: 'post' | 'idea'
  id: string
  title: string
  /** e.g. "Draft", "Terbit", "Skrip siap · 5 slide". */
  status: string
}

/** IDEA_MAX_LENGTH of content-ai, which is server-only. */
export const BULK_TITLE_MAX_LENGTH = 200
export const BULK_ANGLE_MAX_LENGTH = 300
export const BULK_POINT_MAX_LENGTH = 160
/** 1 = a single post; ideas that fit one image (or came from a Reels idea) need not be stretched to two. */
export const MIN_BULK_SLIDES = 1

/**
 * One planned post of a bulk_content card, before anything is written or charged. The owner can rename a new topic,
 * change the angle of what still needs a script, or drop it; the slides and points are the outline the script follows.
 */
export interface BulkPlanItem {
  /** Server-made: becomes the new idea's id and the job's request key, so starting twice makes nothing twice. */
  key: string
  title: string
  angle: string
  pillarId: string | null
  /** A saved idea in Buat this continues; its title stays as saved. */
  ideaId: string | null
  /** The saved idea already has a script: it is drawn as is, without writing a new one. */
  scripted: boolean
  slides: number
  points: string[]
  /** How this post is designed, as the card's Desain panel chose it when approved; absent on older cards (BulkSettings.referenceId). */
  design?: BulkDesign
  /** The chat's picture this post uses, as on IdeaItem. */
  picture?: IdeaAttachment
}

/**
 * One post's design, as Buat's Desain panel picks it: Desain AI following one Acuan of the pool (a group, a pack,
 * AUTO_REFERENCE, or null for none), or a Template Carousely set filled by the worker.
 */
export type BulkDesign =
  | { mode: 'ai'; referenceId: string | null }
  | { mode: 'template'; slug: string; original: boolean; pickedBy: 'ai' | 'user' }

/** The design sent with one edit; null when it isn't one. Whether the group or set exists is checked by the action. Pure. */
export function parseBulkDesign(value: unknown): BulkDesign | null {
  if (typeof value !== 'object' || value === null) return null
  const { mode, referenceId, slug, original, pickedBy } = value as Record<string, unknown>
  if (mode === 'ai') {
    return referenceId === null || referenceId === AUTO_REFERENCE || isUuid(referenceId) || isPackReference(referenceId)
      ? { mode, referenceId }
      : null
  }
  if (mode === 'template' && typeof slug === 'string' && slug.length > 0 && slug.length <= 80 && typeof original === 'boolean' && (pickedBy === 'ai' || pickedBy === 'user')) {
    return { mode, slug, original, pickedBy }
  }
  return null
}

/** The slides a template post's new script is asked for: the worker's writer keeps it within AUTO_SLIDES. Pure. */
export const templateSlides = (item: Pick<BulkPlanItem, 'scripted' | 'slides'>) =>
  item.scripted ? item.slides : Math.min(Math.max(item.slides, AUTO_SLIDES.min), AUTO_SLIDES.max)

/** proposed → (Setuju) starting → started, or proposed → cancelled. Nothing is charged before `starting`. */
export type BulkState = 'proposed' | 'starting' | 'started' | 'cancelled'

/** Shared by every post in a bulk; saved when approved so a resumed start uses the same choices. */
export interface BulkSettings {
  density: TextDensity
  productGroupId: string | null
  /** Design the slides follow: AUTO_REFERENCE (see startingReference), one group's id, a template pack, or null for none. */
  referenceId?: string | null
  /** Colours of every post: a ready palette (PALETTE_PRESETS id), else the template's own when `original`, else the brand's. */
  palette?: string | null
  original?: boolean
}

export function parseBulkSettings(value: unknown, locale: Locale = 'id'): { settings: BulkSettings } | { error: string } {
  const t = optionsTranslator(locale)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { error: t('invalidSettings') }
  const { density, productGroupId, referenceId = AUTO_REFERENCE, palette, original } = value as Record<string, unknown>
  if (!isTextDensity(density)) return { error: t('unknownDensity') }
  if (productGroupId !== null && productGroupId !== AUTO_PRODUCT && !isUuid(productGroupId)) {
    return { error: t('productMissing') }
  }
  if (referenceId !== null && referenceId !== AUTO_REFERENCE && !isUuid(referenceId) && !isPackReference(referenceId)) return { error: t('referenceMissing') }
  // An unknown palette id (an old browser's choice) keeps the brand's colours, as in Buat.
  const colors = palettePreset(palette) ? { palette: palette as string } : original === true ? { original: true } : {}
  return { settings: { density, productGroupId, referenceId, ...colors } }
}

/** What one planned post costs at most: its script (unless it has one) and its images. Pure. */
export const bulkItemCost = (item: Pick<BulkPlanItem, 'scripted' | 'slides' | 'design'>, rates?: BillingCatalog['rates']) =>
  item.design?.mode === 'template'
    // A template post costs half a Desain AI post, its script included (aiTemplateCost).
    ? aiTemplateCost(templateSlides(item), rates)
    : (item.scripted ? 0 : (rates ?? TASK_CREDITS).content_script) + contentCost(item.slides, rates)

/** The owner's changes on the plan card: which posts stay, in order, with their title and angle. */
export interface BulkEdit {
  key: string
  title: string
  angle: string
  design?: BulkDesign
}

/**
 * The plan as the owner approved it: only posts that were planned, each at most once, with a title and angle that
 * may only change where the card lets them. Pure, for tests.
 */
export function applyBulkEdits(plan: BulkPlanItem[], edits: unknown, locale: Locale = 'id'): { plan: BulkPlanItem[] } | { error: string } {
  const t = optionsTranslator(locale)
  if (!Array.isArray(edits)) return { error: t('invalidPlan') }
  const byKey = new Map(plan.map((item) => [item.key, item]))
  const seen = new Set<string>()
  const result: BulkPlanItem[] = []
  for (const edit of edits) {
    if (typeof edit !== 'object' || edit === null) return { error: t('invalidPlan') }
    const { key, title, angle, design } = edit as Record<string, unknown>
    const item = typeof key === 'string' ? byKey.get(key) : undefined
    if (!item || seen.has(item.key)) return { error: t('invalidPlan') }
    seen.add(item.key)
    const nextTitle = item.ideaId ? item.title : typeof title === 'string' ? title.replace(/\s+/g, ' ').trim() : ''
    if (!nextTitle) return { error: t('emptyTitle') }
    if (nextTitle.length > BULK_TITLE_MAX_LENGTH) return { error: t('titleLength', { count: BULK_TITLE_MAX_LENGTH }) }
    const nextAngle = item.scripted ? item.angle : typeof angle === 'string' ? angle.replace(/\r\n/g, '\n').trim() : ''
    if (nextAngle.length > BULK_ANGLE_MAX_LENGTH) return { error: t('angleLength', { count: BULK_ANGLE_MAX_LENGTH }) }
    const nextDesign = design === undefined ? undefined : parseBulkDesign(design)
    if (nextDesign === null) return { error: t('referenceMissing') }
    result.push({ ...item, title: nextTitle, angle: nextAngle, ...(nextDesign ? { design: nextDesign } : {}) })
  }
  if (result.length === 0) return { error: t('pickContent') }
  return { plan: result }
}

/** Mimo's direction for one planned script: its angle, slide count and outline. Pure. */
export function bulkBrief(item: Pick<BulkPlanItem, 'angle' | 'slides' | 'points'>): string {
  return [
    item.angle && `Sudut konten: ${item.angle}`,
    `Tulis tepat ${item.slides} slide.`,
    item.points.length > 0 && 'Hook cover memakai judul dan poin 1 yang sudah disetujui: pertahankan subjek dan maknanya, hanya rapikan agar pas di cover; jangan diganti dengan hook lain.',
    item.points.length > 0 &&
      `Garis besar yang sudah disetujui owner (ikuti urutannya; sesuaikan bila judul berubah):\n${item.points.map((point, index) => `${index + 1}. ${point}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * One post of a started bulk_content card. Only who it is gets stored: how far it got lives in content_jobs and is
 * polled (BulkStatus), so a reload never shows a stale stage.
 */
export interface BulkItem {
  postId: string
  ideaId: string
  title: string
}

/**
 * Where one bulk post stands. `review` is the gate: the script is written and nothing is drawn until the owner
 * approves it. `rendering` is a plan in place whose slide images are still being drawn.
 */
export type BulkStage = 'writing' | 'review' | 'drafting' | 'rendering' | 'done' | 'failed' | 'cancelled' | 'gone'

export interface BulkStatus {
  postId: string
  stage: BulkStage
  error: string | null
  /** Slides whose image failed, once `done`; they are retried in Buat. */
  failedSlides: number
}

export interface BulkStatusResponse {
  rates?: BillingCatalog['rates']
  items: BulkStatus[]
  /** The plan's credits per period, to show a cost as a share of it. */
  planCredits: number
  /** Free carousels left on the trial (no paid period), shown instead of a share of the quota; null for a paying owner. */
  trial?: number | null
}

/** Stages the worker is still moving on its own; the card polls while any item is in one. */
export const BULK_MOVING: ReadonlySet<BulkStage> = new Set(['writing', 'drafting', 'rendering'])

/** A bulk post's stage from its job and its slides. Pure, for tests. */
export function bulkStage(
  job: { kind: 'script' | 'content'; status: 'pending' | 'running' | 'ready' | 'failed' | 'cancelled' } | null,
  slides: { inProgress: number },
): BulkStage {
  if (!job) return 'gone'
  if (job.status === 'failed' || job.status === 'cancelled') return job.status
  if (job.status !== 'ready') return job.kind === 'script' ? 'writing' : 'drafting'
  if (job.kind === 'script') return 'review'
  return slides.inProgress > 0 ? 'rendering' : 'done'
}

/** Brand › Batasan desain as Mimo proposes it: the whole new text, which replaces the old one. */
export interface DesignRulesInput {
  designRules: string
}

/** The proposed rules, trimmed; an error past the brand field's limit or when it isn't text. Empty clears them. */
export function parseDesignRules(value: unknown, locale: Locale = 'id'): { rules: DesignRulesInput } | { error: string } {
  const t = optionsTranslator(locale)
  const text = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).designRules : undefined
  if (typeof text !== 'string') return { error: t('invalidDesignRules') }
  const designRules = text.replace(/\r\n/g, '\n').trim()
  if (Array.from(designRules).length > DESIGN_RULES_MAX_LENGTH) return { error: t('designRulesTooLong', { max: DESIGN_RULES_MAX_LENGTH }) }
  return { rules: { designRules } }
}

/** The most ideas one card lists: a month of content. */
export const MAX_IDEAS = 30

/** One idea Mimo proposes. Nothing is stored in Buat until the owner saves it from the card. */
export interface IdeaItem {
  /** Server-made: becomes the idea's id, so saving it twice makes one idea. */
  key: string
  title: string
  angle: string
  pillarId: string | null
  pillar: string | null
  /** WIB input (YYYY-MM-DDTHH:mm) when the ideas are a calendar. */
  when: string | null
  /** The fact from the search it stands on, with its page (`sourcedBrief`). Cards from before 31 Dec 2026 have none. */
  sourced?: string
  /** The chat's picture this idea uses. The file is the chat's: what is made from the idea gets a copy. */
  picture?: IdeaAttachment
}

/** A text to copy: a caption, a hook, a bio, hashtags, a reply. */
export interface CopyItem {
  label: string
  text: string
}

/** What a confirmation card would save, by its kind. */
type ConfirmChange =
  | { kind: 'strategy'; payload: ContentStrategy }
  | { kind: 'auto_dm_rule'; payload: AutoDmRuleInput }
  | { kind: 'design_rules'; payload: DesignRulesInput }

export type ConfirmKind = ConfirmChange['kind']

export type ChatPart =
  /** `path` is the stored picture, which Mimo looks at again in the next messages; older messages and PDFs have none. */
  | { type: 'attachment'; kind: AttachmentKind; name: string; size: number; path?: string }
  | { type: 'sources'; query: string; results: SourceLink[] }
  | { type: 'competitors'; query: string; competitors: CompetitorView[] }
  | { type: 'analysis'; competitors: string[]; hooks: string[]; frequency: string; pillars: string[] }
  | { type: 'scripts'; items: ScriptItem[]; errors: string[] }
  | { type: 'ideas'; title: string; items: IdeaItem[] }
  | { type: 'copy'; title: string; items: CopyItem[] }
  /** An empty query lists the account's newest content. */
  | { type: 'content_status'; query: string; items: StatusItem[] }
  | { type: 'schedule'; id: string; items: ScheduleRef[]; from?: string; times?: string[] }
  | ({ type: 'analytics'; syncedAt: string | null } & AnalyticsDigest)
  | { type: 'bulk'; id: string; state: BulkState; plan: BulkPlanItem[]; items: BulkItem[]; errors: string[]; settings?: BulkSettings }
  | ({ type: 'confirm'; id: string; title: string; lines: string[]; state: 'pending' | 'saved' | 'cancelled' } & ConfirmChange)
  | { type: 'tool_error'; tool: string; message: string }
  /** The whole answer failed; the message's text is empty. */
  | { type: 'failed'; message: string }

/** Cards that are the answer themselves; the numbers and sources Mimo read on the way only back them. */
export const isResultPart = (part: ChatPart) => ['ideas', 'bulk', 'scripts', 'copy', 'confirm', 'schedule'].includes(part.type)

export interface ChatMessageView {
  id: string
  role: 'user' | 'assistant'
  content: string
  parts: ChatPart[]
  /** ISO time. */
  createdAt: string
}

export interface ChatSessionView {
  id: string
  title: string
  /** ISO time. */
  updatedAt: string
}

/** A tool Mimo used for the answer it is making. */
export interface ChatStep {
  name: string
  done: boolean
}

/** What the route streams back, one JSON object per line. */
export type ChatEvent =
  /** First: the job that answers the message, so the chat can follow it again after a cut connection. */
  | { type: 'job'; id: string; sessionId: string }
  /**
   * What Mimo is doing: the tool it last started, every tool so far, and the answer as written so far (all of it, so
   * a follower that joins late misses nothing).
   */
  | { type: 'tool'; name: string | null; steps: ChatStep[]; text: string }
  | { type: 'done'; sessionId: string; created: boolean; user: ChatMessageView; assistant: ChatMessageView }
  /** The answer could not be stored; the owner's message was. */
  | { type: 'error'; sessionId: string; message: string }

export const TOOL_LABELS = {
  web_search: idMessages.options.tools.web_search,
  check_content_status: idMessages.options.tools.check_content_status,
  intel_kompetitor: idMessages.options.tools.intel_kompetitor,
  suggest_ideas: idMessages.options.tools.suggest_ideas,
  write_copy: idMessages.options.tools.write_copy,
  analyze_and_draft: idMessages.options.tools.analyze_and_draft,
  bulk_content: idMessages.options.tools.bulk_content,
  schedule_content: idMessages.options.tools.schedule_content,
  read_analytics: idMessages.options.tools.read_analytics,
  update_content_strategy: idMessages.options.tools.update_content_strategy,
  update_design_rules: idMessages.options.tools.update_design_rules,
  create_auto_dm_rule: idMessages.options.tools.create_auto_dm_rule,
}

export const THINKING_LABEL = idMessages.options.thinking

export type SuggestionContext = 'empty' | 'after_deep_search' | 'after_script'

const SUGGESTIONS = idMessages.options.suggestions

/** A new conversation's shortcut cards (mimo.chat.shortcuts), in the order they show. */
export const MIMO_SHORTCUTS = ['pillar', 'weekIdeas', 'learnAccount', 'topContent', 'moreLikeTop', 'scheduleWeek'] as const
export type MimoShortcut = (typeof MIMO_SHORTCUTS)[number]
/** Shortcuts the owner finishes in the box (an @username); the others send at once. */
export const shortcutNeedsInput = (shortcut: MimoShortcut) => shortcut === 'learnAccount'

/** Static snippets for where the chat stands: no AI request just for suggestions. A new chat shows the shortcuts. */
export const suggestionsFor = (context: Exclude<SuggestionContext, 'empty'>, locale: Locale = 'id') => Object.values((locale === 'en' ? enMessages.options.suggestions : SUGGESTIONS)[context])

/** Which snippets fit after the newest message, or null for none. */
export function suggestionContext(messages: Pick<ChatMessageView, 'role' | 'parts'>[]): SuggestionContext | null {
  const last = messages.at(-1)
  if (!last) return 'empty'
  if (last.role !== 'assistant') return null
  if (last.parts.some((part) => part.type === 'scripts' && part.items.some((item) => item.state === 'saved'))) {
    return 'after_script'
  }
  if (last.parts.some((part) => part.type === 'competitors' && part.competitors.length > 0)) return 'after_deep_search'
  return null
}

/** Asks Mimo to analyze the picked accounts, from the competitor cards. */
export const analyzeRequest = (usernames: string[], locale: Locale = 'id') =>
  optionsTranslator(locale)('analyzeRequest', { accounts: usernames.map((name) => `@${name}`).join(', ') })
