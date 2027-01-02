// The test site's main worker: writes and draws carousels and answers Mimo's chat, and nothing else. No publishing, Stories, Threads, DMs,
// comments, payments, trends, Gemini login or reports, so it can't reach a person or a real account. Production runs index.ts.
import { releaseStaleCredits } from '@/lib/ai'
import { claimChatJob, processChatJob } from '@/lib/chat-jobs'
import { processContentJob } from '@/lib/content-generation'
import { claimContentJob, claimTemplateJob } from '@/lib/content-jobs'
import { claimEditorialReference, processEditorialReference } from '@/lib/editorial-reference'
import { describeError } from '@/lib/errors'
import { claimIdeaJob, processIdeaJob } from '@/lib/idea-jobs'
import { claimSlideEdit, processSlideEditJob } from '@/lib/slide-edit-jobs'
import { processSlide } from '@/lib/slide-generation'
import { claimNextSlide } from '@/lib/slides'
import { processTemplateJob } from '@/lib/template-job'

const IDLE_MS = 3_000
/** Fewer than production's 6, as both share one 9Router, but enough for a six-slide post in its two waves. */
const SLIDE_SLOTS = 4
const CREDITS_MS = 60_000

if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')) {
  throw new Error('Pekerja ini hanya untuk situs uji: databasenya harus di komputer yang sama')
}

let stopping = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { stopping = true })

async function pause(ms: number): Promise<void> {
  for (const until = Date.now() + ms; !stopping && Date.now() < until;) await new Promise((done) => setTimeout(done, 500))
}

async function serve<T>(name: string, claim: () => Promise<T | null>, work: (job: T) => Promise<unknown>): Promise<void> {
  while (!stopping) {
    try {
      const job = await claim()
      if (job) {
        const from = Date.now()
        console.log(`[konten-uji] ${name} mulai`)
        await work(job)
        console.log(`[konten-uji] ${name} selesai ${Math.round((Date.now() - from) / 1000)} detik`)
        continue
      }
    } catch (error) {
      console.error(`[konten-uji] ${name} gagal:`, describeError(error))
    }
    await pause(IDLE_MS)
  }
}

async function credits(): Promise<void> {
  while (!stopping) {
    try { await releaseStaleCredits() }
    catch (error) { console.error('[konten-uji] pengembalian kredit gagal:', describeError(error)) }
    await pause(CREDITS_MS)
  }
}

async function main(): Promise<void> {
  console.log('[konten-uji] berjalan: carousel dan Mimo saja, tanpa penerbitan')
  await Promise.all([
    serve('naskah', claimContentJob, processContentJob),
    serve('templat', claimTemplateJob, processTemplateJob),
    serve('revisi', claimSlideEdit, processSlideEditJob),
    serve('ide', claimIdeaJob, processIdeaJob),
    serve('mimo', claimChatJob, processChatJob),
    serve('acuan', claimEditorialReference, processEditorialReference),
    ...Array.from({ length: SLIDE_SLOTS }, () => serve('slide', claimNextSlide, processSlide)),
    credits(),
  ])
  console.log('[konten-uji] berhenti')
}

void main()
