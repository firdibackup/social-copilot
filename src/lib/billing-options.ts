import { intlLocale, type Locale } from '@/i18n/locale-config'
import type { LoggedTask } from './ai'
import idCommon from '../../messages/id/common.json'
import enCommon from '../../messages/en/common.json'

/** The one plan. Credits are the period's AI allowance: of 10,000, a 5-slide post (103 credits) is about 1%. */
export interface Plan {
  name: string
  priceIdr: number
  days: number
  credits: number
}

/**
 * The plan until an admin changes it in /admin/pengaturan (app_settings; getPlan() in src/lib/app-settings.ts).
 * A table of plans comes with the second plan.
 */
export const DEFAULT_PLAN: Plan = { name: 'Carousely 30 hari', priceIdr: 99_000, days: 30, credits: 10_000 }

/** One image. Images cost the most at 9Router, so they weigh the most. */
export const IMAGE_CREDITS = 20

/**
 * What one request of each kind costs. A new post is paid once, up front: `content` plus every slide's image
 * (contentCost); its images then cost nothing (`content_slide`). An edit through the composer is paid by itself.
 */
export const TASK_CREDITS: Record<LoggedTask, number> = {
  content: 3,
  content_slide: 0,
  slide_edit: IMAGE_CREDITS,
  caption_edit: 2,
  threads_write: 3,
  threads_edit: 2,
  content_ideas: 2,
  content_script: 3,
  brand_profile: 5,
  brand_visual: 10,
  brand_strategy: 5,
  website_catalog: 10,
  /** Per photo, not per request: one request tags a batch of photos (tagCost). */
  asset_tags: 1,
  /** The ✨ AI button of a DM or comment reply. */
  reply_draft: 1,
  /** Admin › Template: the admin's own analysis, never charged (runLogged's `unmetered`). */
  template_analysis: 0,
  /** Brand › Referensi › Dari grid: per request, which sorts up to 12 cut-out designs at once. */
  reference_labels: 2,
  /**
   * Mimo costs no credits: chat and Intel Kompetitor are capped per day instead (DAILY_LIMITS in chat-options.ts),
   * with atomic counters; these rows remain the audit log. A script it writes is still `content_script`.
   */
  chat: 0,
  deep_search: 0,
  chat_summary: 0,
  /** Per unit: see magicLayerUnits and OBJECT_SPLIT_UNITS. Not in the trial. */
  magic_layers: 10,
  /** Brand › Akun acuan tulisan: run once per brand by the worker (runLogged's `unmetered`). */
  editorial_reference: 0,
  /** One export of the video editor; the same video again within EXPORT_WINDOW_MS is free (video/export-terms.ts). */
  video_export: 20,
}

/**
 * Units of the magic_layers rate one Lapisan ajaib run costs: 3 for reading the slide with the stronger (Opus)
 * vision model plus the edit that erases it, 2 more for splitting out the person/object (beta) with its two edits.
 */
export const magicLayerUnits = (splitObject: boolean) => (splitObject ? 5 : 3)

/**
 * Units of the magic_layers rate the editor's own "Pisahkan objek" costs (on the background or an image layer):
 * the Opus subject detection plus two image edits (the green-screen cut-out and the removal).
 */
export const OBJECT_SPLIT_UNITS = 4

/**
 * Units of the magic_layers rate one Elemen AI costs in the editor: a single image request (the element on a green
 * screen, keyed out in code). At the default rates that is the price of one slide image.
 */
export const AI_ELEMENT_UNITS = 2

/**
 * The free trial of a user who has never paid or whose period ended. Nothing in it ever resets.
 *
 * Content: `contents` new AI carousels at once and `contentsBonus` more after the Instagram login, of at most
 * `maxSlides` slides. Each is TRIAL_TASKS.content trial credits; the database decides the allowance from
 * app_settings (trial_content_allowance, reserve_trial_credits), so every caller charges the same.
 */
export interface TrialLimits {
  contents: number
  contentsBonus: number
  maxSlides: number
  /** Mimo messages, in total. */
  chatMessages: number
  /** AI revisions of a slide or a caption through the composer. Editing by hand is free and uncounted. */
  revision: number
  /** Idea lists and scripts: text only, so the trial can go from an idea to a carousel. */
  writing: number
  /** Scheduled Instagram posts the worker publishes; taken when it publishes, given back when that fails. */
  publish: number
  /** Free carousels a day over all users together. */
  dailyContents: number
  /** Storage per free user in MB, over the media and brand buckets; a full one only blocks new files. */
  storageMb: number
  /** Videos exported from the video editor, in total. */
  videos: number
  /** The longest video of a free account, in seconds. */
  videoSeconds: number
  /** How often the same video may be exported again within its 24 hours. */
  videoRepeats: number
  /** Storage per free user in MB for the video editor's files, apart from `storageMb`. */
  videoStorageMb: number
  /** Days after its export that a free account's video project is deleted with its files. */
  videoDays: number
}

/** Admin › Pengaturan › Paket gratis overrides these (app_settings.trial_*); they are the columns' defaults too. */
export const DEFAULT_TRIAL_LIMITS: TrialLimits = {
  contents: 2,
  contentsBonus: 1,
  maxSlides: 5,
  chatMessages: 10,
  revision: 2,
  writing: 6,
  publish: 3,
  dailyContents: 60,
  storageMb: 50,
  videos: 1,
  videoSeconds: 60,
  videoRepeats: 3,
  videoStorageMb: 200,
  videoDays: 7,
}

/**
 * What the trial covers at a fixed price: a new AI carousel (its images ride on it, as for a paid post), and
 * Mimo's answers to the trial's messages. TRIAL_COUNTED covers more, by count. Every other task needs a subscription.
 */
export const TRIAL_TASKS: Partial<Record<LoggedTask, number>> = { content: 3, content_slide: 0, chat: 0, chat_summary: 0 }

/** The trial's counters in trial_usage; each allows that many uses of TrialLimits in total. */
export type TrialCounter = 'revision' | 'writing' | 'script' | 'publish' | 'videos'

/** How often a free user has Buat write the slides of one carousel; what one leaves goes to the next. */
export const SCRIPTS_PER_CONTENT = 3

/** The `script` counter's limit: none without a free carousel left, since its script could never be made. */
export const trialScriptLimit = ({ contentLimit, contentUsed }: Pick<TrialStatus, 'contentLimit' | 'contentUsed'>) =>
  contentUsed < contentLimit ? SCRIPTS_PER_CONTENT * (contentUsed + 1) : 0

/** The tasks the trial covers by count instead of by price. */
export const TRIAL_COUNTED: Partial<Record<LoggedTask, TrialCounter>> = {
  slide_edit: 'revision',
  caption_edit: 'revision',
  content_script: 'writing',
  content_ideas: 'writing',
  video_export: 'videos',
}

/** What is left of a user's trial, for the meter and the paywall. */
export interface TrialStatus {
  contentLimit: number
  contentUsed: number
  chatUsed: number
  revisionUsed: number
  /** Scheduled posts the worker published, out of `limits.publish`. */
  publishUsed: number
  /** Whether the Instagram login is done, which opens the bonus carousels. */
  connected: boolean
  /** The limits that apply now. */
  limits: TrialLimits
}

/** The answer to anything the trial doesn't cover or has used up; the client opens the upgrade dialog on it. */
export const trialLimitMessage = (locale: Locale = 'id') => (locale === 'en' ? enCommon : idCommon).trial.limit

/** Why the worker failed a free user's post: the free automatic posts are used up. The editor offers the paywall on it. */
export const freePublishUsedMessage = (limit: number, locale: Locale = 'id') =>
  (locale === 'en' ? enCommon : idCommon).trial.publishUsed.replace('{limit}', String(limit))

/** Whether a post's error is freePublishUsedMessage, in either language and whatever the limit was then. */
export function isFreePublishUsedMessage(error: string | null): boolean {
  if (!error) return false
  return [idCommon, enCommon].some((messages) => {
    const [before, after] = messages.trial.publishUsed.split('{limit}')
    return error.startsWith(before) && error.endsWith(after) && /^\d+$/.test(error.slice(before.length, error.length - after.length))
  })
}

/**
 * A new post with `slides` images: its caption and plan plus every image. Pisah ajaib is no longer made ahead for
 * new slides (owner, 2026-12-25: it took Google Gemini VPS's one queue from the slides); it is charged when the owner runs it.
 */
export const contentCost = (slides: number, rates = { ...TASK_CREDITS, image: IMAGE_CREDITS }) =>
  rates.content + slides * rates.image

/** A Template Carousely post whose empty photo slots get AI photos: half a Desain AI post of the same length, script included. */
export const aiTemplateCost = (slides: number, rates = { ...TASK_CREDITS, image: IMAGE_CREDITS }) =>
  Math.ceil(contentCost(slides, rates) / 2)

/** Tagging `photos` photos with AI. */
export const tagCost = (photos: number) => photos * TASK_CREDITS.asset_tags

/**
 * Share of the period's `credits` spent, 0–100, rounded down so 100% means truly spent. Multiplying first keeps it
 * exact: (290 / 1000) * 100 is 28.999… in floating point. Below 0 after an admin gave credits back.
 */
export const usedPercent = (used: number, credits: number) =>
  Math.max(0, Math.min(100, Math.floor((used * 100) / credits)))


/** What a cost is as a share of the period's `total` credits, e.g. "6,3%" or "0,2%". A small cost reads "0,1%", never a free "0%". */
export const formatCreditShare = (credits: number, total: number, locale: Locale = 'id') => {
  const share = (credits / total) * 100
  return `${new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 1 }).format(credits > 0 ? Math.max(0.1, share) : share)}%`
}

/** e.g. "Rp 99.000", with a no-break space. */
export const formatRupiah = (amount: number, locale: Locale = 'id') =>
  new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount)
