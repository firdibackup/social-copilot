// Worker: `npm run worker`. Runs apart from Next, locally or on the VPS under pm2/systemd. Loops in one process:
// publishing scheduled posts to Instagram (and their Stories) and to Threads, making AI slides so they don't depend on the owner's
// browser tab, revising them, and refreshing Threads tokens once a day.
import { pollComments } from '@/lib/comment-sync'
import { claimCommentPoll, claimDmPoll } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { pollDms } from '@/lib/inbox-sync'
import { releaseStaleCredits } from '@/lib/ai'
import { reconcilePayments } from '@/lib/billing'
import { claimChatJob, processChatJob } from '@/lib/chat-jobs'
import { claimContentJob, claimTemplateJob } from '@/lib/content-jobs'
import { claimIdeaJob, processIdeaJob } from '@/lib/idea-jobs'
import { processContentJob } from '@/lib/content-generation'
import { claimDueStory } from '@/lib/post-stories'
import { claimDueTikTok } from '@/lib/post-tiktok'
import { claimDueThreads } from '@/lib/post-threads'
import { claimDuePost } from '@/lib/posts'
import { processSlide } from '@/lib/slide-generation'
import { processTemplateJob } from '@/lib/template-job'
import { claimSlideEdit, processSlideEditJob } from '@/lib/slide-edit-jobs'
import { claimNextSlide } from '@/lib/slides'
import { refreshExpiringThreadsTokens } from '@/lib/threads-connection'
import { tiktokConfigured } from '@/lib/tiktok-api'
import { refreshExpiringTikTokTokens, tiktokDmLogin } from '@/lib/tiktok-connection'
import { refreshTrendIdeas, trendRunDue } from '@/lib/trend-ideas'
import { quotaConfigured, refreshRouterQuota } from '@/lib/router-quota'
import { maybeStartGeminiLogin } from '@/lib/gemini-login'
import { geminiVpsConfigured, syncGeminiVps } from '@/lib/gemini-vps'
import { applyRouterQuota, pruneChannelUses } from '@/lib/image-channel-status'
import { sendCreditReport } from '@/lib/credit-report'
import { syncApifyKeys } from '@/lib/apify-keys'
import { REPORT_HOURS_WIB, dueReportSlot } from '@/lib/credit-report-options'
import { inTurn } from './in-turn'
import { processPost } from './publish'
import { processStory } from './story-publish'
import { processTikTokPost } from './tiktok-publish'
import { processThreadsPost } from './threads-publish'
import { claimEditorialReference, processEditorialReference } from '../lib/editorial-reference'

/** Template posts made at once: each draws up to 3 AI photos at a time and its pages in memory. */
const TEMPLATE_SLOTS = 2
const PUBLISH_IDLE_MS = 5_000
const SLIDE_IDLE_MS = 3_000
/** Threads tokens left alone for 60 days can't be refreshed any more; once a day keeps idle ones alive. */
const TOKEN_REFRESH_MS = 24 * 60 * 60 * 1000
/**
 * Slides made at once, across posts. Within a post they go in two waves (claim_next_slide): cover, CTA and the first
 * inner slide together, then the other inner slides once one inner slide is ready. 9Router answered 8 image requests
 * at once without a 429 or a slowdown (13 Dec 2026); 6 leaves room for Pisah ajaib and the editor's own requests.
 */
const SLIDE_SLOTS = 6
/**
 * Draft posts written at once. One takes about 20 seconds, nearly all of it waiting on the AI; one at a time left the
 * last of 50 owners waiting a quarter of an hour.
 */
const CONTENT_SLOTS = 3
/** Mimo's answers are looked for every second, so a message starts almost at once. */
const CHAT_IDLE_MS = 1_000
/** A brand's writing reference is found once; the queue is rarely busy. */
const EDITORIAL_IDLE_MS = 15_000
/** 9Router answered 8 chat requests at once as fast as one (20 Dec 2026). */
const CHAT_SLOTS = 8
/** Cari ide: a search takes 30 to 90 seconds and mostly waits on the AI, so 4 owners are served at once. */
const IDEA_SLOTS = 4
/** Slide revisions: the owner is watching, so they are looked for every second and have slots of their own. */
const EDIT_SLOTS = 4
/**
 * DMs: each look waits about 3 seconds on Instagram, so 4 at once serve 4 owners with the DM tab open or an
 * active Auto DM rule every 3 to 4 seconds, or about 80 accounts a minute in the background.
 */
const DM_SLOTS = 4
/** Comments for Auto DM: a look takes about a second, so 2 at once serve 10 accounts with rules every 5 seconds. */
const COMMENT_SLOTS = 2
const DM_IDLE_MS = 1_000
/** Ide Konten refreshes every hour; looking every 5 minutes catches the hour soon after a restart. */
const TREND_CHECK_MS = 5 * 60_000
/** Admin's 9Router quota bars: often enough that a few images between readings measure their cost. */
/** The 9Router channels' quota and status for Admin › Saluran gambar, close to live; reading draws no image. */
const QUOTA_CHECK_MS = 60_000
const GEMINI_VPS_CHECK_MS = 60_000
const CHANNEL_PRUNE_MS = 60 * 60_000
const CREDIT_REPORT_CHECK_MS = 60_000

let stopping = false
const wakers = new Set<() => void>()

function sleep(ms: number): Promise<void> {
  // A loop that finishes its job after the stop signal must not start waiting (the token loop: a whole day).
  if (stopping) return Promise.resolve()
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer)
      wakers.delete(wake)
      resolve()
    }
    const timer = setTimeout(wake, ms)
    wakers.add(wake)
  })
}

// Finish the post and slides in hand, then exit. A hard kill mid-publish is still safe: the post is reclaimed
// after 10 minutes and its container checked with Instagram first; a slide is taken again after 5 minutes.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopping = true
    for (const wake of [...wakers]) wake()
  })
}

const nextSlide = inTurn(claimNextSlide, () => sleep(SLIDE_IDLE_MS), () => stopping)
const nextContentJob = inTurn(claimContentJob, () => sleep(SLIDE_IDLE_MS), () => stopping)
const nextTemplateJob = inTurn(claimTemplateJob, () => sleep(SLIDE_IDLE_MS), () => stopping)
const nextSlideEdit = inTurn(claimSlideEdit, () => sleep(CHAT_IDLE_MS), () => stopping)
const nextIdeaJob = inTurn(claimIdeaJob, () => sleep(CHAT_IDLE_MS), () => stopping)
const nextChatJob = inTurn(claimChatJob, () => sleep(CHAT_IDLE_MS), () => stopping)
const nextDmPoll = inTurn(claimDmPoll, () => sleep(DM_IDLE_MS), () => stopping)
const nextCommentPoll = inTurn(claimCommentPoll, () => sleep(DM_IDLE_MS), () => stopping)

async function publishLoop(): Promise<void> {
  while (!stopping) {
    try {
      const post = await claimDuePost()
      if (post) {
        await processPost(post)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus publish gagal:', describeError(error))
    }
    await sleep(PUBLISH_IDLE_MS)
  }
}

/** Threads goes out on its own loop: an Instagram post and its Threads version publish independently. */
async function threadsLoop(): Promise<void> {
  while (!stopping) {
    try {
      const claimed = await claimDueThreads()
      if (claimed) {
        await processThreadsPost(claimed)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus Threads gagal:', describeError(error))
    }
    await sleep(PUBLISH_IDLE_MS)
  }
}

/** A post's Story goes out after the post, on its own loop, so a slow Story never holds up the next post. */
async function storyLoop(): Promise<void> {
  while (!stopping) {
    try {
      const claimed = await claimDueStory()
      if (claimed) {
        await processStory(claimed)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus Story gagal:', describeError(error))
    }
    await sleep(PUBLISH_IDLE_MS)
  }
}

/** TikTok goes out on its own loop too: waiting for its answer never holds up Instagram or Threads. */
async function tiktokLoop(): Promise<void> {
  // Without the keys nobody can connect TikTok, and its tables may not be there yet.
  if (!tiktokConfigured()) return
  while (!stopping) {
    try {
      const claimed = await claimDueTikTok()
      if (claimed) {
        await processTikTokPost(claimed)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus TikTok gagal:', describeError(error))
    }
    await sleep(PUBLISH_IDLE_MS)
  }
}

async function tokenLoop(): Promise<void> {
  while (!stopping) {
    try {
      const refreshed = await refreshExpiringThreadsTokens()
      if (refreshed > 0) console.log(`[worker] ${refreshed} token Threads diperbarui`)
    } catch (error) {
      console.error('[worker] refresh token Threads gagal:', describeError(error))
    }
    try {
      const refreshed = (await refreshExpiringTikTokTokens()) + (await tiktokDmLogin.refreshExpiring())
      if (refreshed > 0) console.log(`[worker] ${refreshed} token TikTok diperbarui`)
    } catch (error) {
      console.error('[worker] refresh token TikTok gagal:', describeError(error))
    }
    await sleep(TOKEN_REFRESH_MS)
  }
}

async function slideLoop(): Promise<void> {
  while (!stopping) {
    try {
      const claimed = await nextSlide()
      if (claimed) {
        await processSlide(claimed)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus slide gagal:', describeError(error))
    }
    await sleep(SLIDE_IDLE_MS)
  }
}

async function contentLoop(): Promise<void> {
  while (!stopping) {
    try {
      const job = await nextContentJob()
      if (job) {
        await processContentJob(job)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus draft gagal:', describeError(error))
    }
    await sleep(SLIDE_IDLE_MS)
  }
}

/** Template Carousely posts: the script, the text, the photos and the pages drawn here, so the owner may leave. */
async function templateLoop(): Promise<void> {
  while (!stopping) {
    try {
      const job = await nextTemplateJob()
      if (job) {
        await processTemplateJob(job)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus template gagal:', describeError(error))
    }
    await sleep(SLIDE_IDLE_MS)
  }
}

/** Brand › Akun acuan tulisan: one brand at a time; a run waits minutes on Apify and the AI, never on a person. */
async function editorialLoop(): Promise<void> {
  while (!stopping) {
    try {
      const row = await claimEditorialReference()
      if (row) {
        await processEditorialReference(row)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus akun acuan tulisan gagal:', describeError(error))
    }
    await sleep(EDITORIAL_IDLE_MS)
  }
}

/** Slide revisions from the composer, so they land even when the owner leaves the page. */
async function editLoop(): Promise<void> {
  while (!stopping) {
    try {
      const job = await nextSlideEdit()
      if (job) {
        await processSlideEditJob(job)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus revisi slide gagal:', describeError(error))
    }
    await sleep(CHAT_IDLE_MS)
  }
}

/** Cari ide, so the ideas arrive even when the owner closes the page. */
async function ideaLoop(): Promise<void> {
  while (!stopping) {
    try {
      const job = await nextIdeaJob()
      if (job) {
        await processIdeaJob(job)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus cari ide gagal:', describeError(error))
    }
    await sleep(CHAT_IDLE_MS)
  }
}

/** Ide Konten: news and trends judged by the AI every hour, for every owner at once. */
async function trendLoop(): Promise<void> {
  while (!stopping) {
    try {
      if (await trendRunDue()) {
        const added = await refreshTrendIdeas()
        console.log(`[worker] ide tren diperbarui: ${added} ide baru`)
      }
    } catch (error) {
      console.error('[worker] pembaruan ide tren gagal:', describeError(error))
    }
    await sleep(TREND_CHECK_MS)
  }
}

/**
 * Admin's 9Router quota, every minute, and from it whether the Antigravity and ChatGPT channels can draw: read only with
 * the dashboard password set.
 */
async function quotaLoop(): Promise<void> {
  if (!quotaConfigured()) return
  while (!stopping) {
    try {
      await applyRouterQuota(await refreshRouterQuota())
    } catch (error) {
      console.error('[worker] kuota 9Router gagal dibaca:', describeError(error))
    }
    await sleep(QUOTA_CHECK_MS)
  }
}

/**
 * Google Gemini VPS: puts a newly saved cookie in place and records whether it is signed in, every minute, and signs
 * the Google account in again by itself when it was signed out (or when the admin asks).
 */
async function geminiVpsLoop(): Promise<void> {
  let prunedAt = 0
  while (!stopping) {
    if (geminiVpsConfigured()) {
      let signedOut = false
      try {
        signedOut = await syncGeminiVps()
      } catch (error) {
        console.error('[worker] Google Gemini VPS gagal dicek:', describeError(error))
      }
      try {
        await maybeStartGeminiLogin(signedOut)
      } catch (error) {
        console.error('[worker] login Google Gemini VPS gagal dicek:', describeError(error))
      }
    }
    if (Date.now() - prunedAt >= CHANNEL_PRUNE_MS) {
      prunedAt = Date.now()
      try {
        await pruneChannelUses()
      } catch (error) {
        console.error('[worker] catatan saluran gambar gagal dibersihkan:', describeError(error))
      }
    }
    await sleep(GEMINI_VPS_CHECK_MS)
  }
}

/**
 * The owner's credit report on Telegram at REPORT_HOURS_WIB. The slot sent is kept in memory: a restart within 10 minutes
 * after a report sends it again, one later in the slot skips it.
 */
async function creditReportLoop(): Promise<void> {
  let lastSent: string | null = null
  while (!stopping) {
    const slot = dueReportSlot(Date.now(), lastSent)
    if (slot) {
      lastSent = slot.key
      try {
        if (await sendCreditReport(`laporan ${slot.number} dari ${REPORT_HOURS_WIB.length}`)) console.log(`[worker] laporan kredit ${slot.key} terkirim`)
      } catch (error) {
        console.error('[worker] laporan kredit gagal:', describeError(error))
      }
    }
    await sleep(CREDIT_REPORT_CHECK_MS)
  }
}

/**
 * Admin › Apify's keys: each active key's usage every 10 minutes (checked each minute for keys just saved or due back),
 * and a Telegram message to the owner when a key's status changes. The same error is logged once, not every minute.
 */
async function apifyKeyLoop(): Promise<void> {
  let lastError = ''
  while (!stopping) {
    try {
      await syncApifyKeys()
      lastError = ''
    } catch (error) {
      const message = describeError(error)
      if (message !== lastError) console.error('[worker] kunci Apify gagal dicek:', message)
      lastError = message
    }
    await sleep(60_000)
  }
}

/** Mimo's answers: several at once, since an answer mostly waits on the AI. */
async function chatLoop(): Promise<void> {
  while (!stopping) {
    try {
      const job = await nextChatJob()
      if (job) {
        await processChatJob(job)
        continue
      }
    } catch (error) {
      console.error('[worker] siklus chat Mimo gagal:', describeError(error))
    }
    await sleep(CHAT_IDLE_MS)
  }
}

/**
 * New DMs, also when Meta's webhook stays silent: every 3 seconds while the owner has them open or runs Auto DM, else
 * every minute.
 */
async function dmLoop(): Promise<void> {
  while (!stopping) {
    try {
      const poll = await nextDmPoll()
      if (poll) {
        await pollDms(poll)
        continue
      }
    } catch (error) {
      console.error('[worker] tarik DM gagal:', describeError(error))
    }
    await sleep(DM_IDLE_MS)
  }
}

/** New comments for Auto DM, also when Meta's webhook stays silent. */
async function commentLoop(): Promise<void> {
  while (!stopping) {
    try {
      const userId = await nextCommentPoll()
      if (userId) {
        await pollComments(userId)
        continue
      }
    } catch (error) {
      console.error('[worker] tarik komentar gagal:', describeError(error))
    }
    await sleep(DM_IDLE_MS)
  }
}

async function main(): Promise<void> {
  // WORKER_ONLY=template runs the template loop alone: a second worker for a branch whose other loops the main one runs.
  if (process.env.WORKER_ONLY === 'template') {
    console.log(`[worker] berjalan: hanya template ${TEMPLATE_SLOTS} sekaligus`)
    await Promise.all(Array.from({ length: TEMPLATE_SLOTS }, templateLoop))
    return
  }
  console.log(`[worker] berjalan: draft/skrip ${CONTENT_SLOTS} sekaligus, publish Instagram, Story, Threads, dan TikTok setiap 5 detik, slide AI ${SLIDE_SLOTS} sekaligus, revisi slide ${EDIT_SLOTS} sekaligus, chat Mimo ${CHAT_SLOTS} sekaligus, cari ide ${IDEA_SLOTS} sekaligus, DM baru tiap 3 detik saat dibuka atau ada Auto DM aktif (selain itu tiap menit), komentar untuk Auto DM tiap 5 detik, ide tren tiap jam`)
  await Promise.all([
    billingLoop(), publishLoop(), storyLoop(), threadsLoop(), tiktokLoop(), tokenLoop(), editorialLoop(), trendLoop(), quotaLoop(), geminiVpsLoop(), creditReportLoop(), apifyKeyLoop(),
    ...Array.from({ length: CONTENT_SLOTS }, contentLoop),
    ...Array.from({ length: SLIDE_SLOTS }, slideLoop),
    ...Array.from({ length: EDIT_SLOTS }, editLoop),
    ...Array.from({ length: CHAT_SLOTS }, chatLoop),
    ...Array.from({ length: IDEA_SLOTS }, ideaLoop),
    ...Array.from({ length: DM_SLOTS }, dmLoop),
    ...Array.from({ length: COMMENT_SLOTS }, commentLoop),
    ...Array.from({ length: TEMPLATE_SLOTS }, templateLoop),
  ])
  console.log('[worker] berhenti')
}

void main()

async function billingLoop(): Promise<void> {
  while (!stopping) {
    try { await reconcilePayments() }
    catch (error) { console.error('[worker] pemeriksaan pembayaran gagal:', describeError(error)) }
    try {
      const released = await releaseStaleCredits()
      if (released > 0) console.log(`[worker] ${released} kredit tertahan dikembalikan`)
    } catch (error) { console.error('[worker] pengembalian kredit gagal:', describeError(error)) }
    await sleep(60_000)
  }
}
