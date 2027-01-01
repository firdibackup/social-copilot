// Video worker: `npm run worker:video`. Apart from the other worker, so a render that dies or eats memory never holds up
// slides, chat or publishing. One job of each group at a time, and only
// one of them at the heavy work (heavy.ts): a render, a conversion or a transcription. The rest mostly waits on others.
import { getAppSettings } from '@/lib/app-settings'
import { describeError } from '@/lib/errors'
import { processVideoJob, sweepVideoFiles } from '@/lib/video/job-runner'
import { claimVideoJob } from '@/lib/video/jobs'
import type { JobKind } from '@/lib/video/options'
import { placeLeftPlans } from '@/lib/video/reel-plan'
import { collectTikTokTrends, tikTokRunDue, type ReadFilm } from '@/lib/tiktok-trends'
import { tikTokSession } from '@/lib/video/tiktok'
import { readFilm } from '@/lib/video/tiktok-source'

const IDLE_MS = 3_000
const PLAN_MS = 60_000
const SWEEP_MS = 60 * 60 * 1000
const TREND_CHECK_MS = 10 * 60 * 1000
/** For one film of the list, waiting for another heavy job included. */
const READ_MS = 10 * 60 * 1000

/** Aborted by pm2's stop signal: the job in hand goes back in the queue instead of holding up the restart. */
const stopping = new AbortController()

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); stopping.signal.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    stopping.signal.addEventListener('abort', done)
    if (stopping.signal.aborted) done()
  })
}

async function jobLoop(kinds: readonly JobKind[]): Promise<void> {
  while (!stopping.signal.aborted) {
    try {
      // Switched off in Admin › Pengaturan: what runs is finished, what waits stays in the queue and holds no credits.
      const job = (await getAppSettings()).videoAccess === 'off' ? null : await claimVideoJob(kinds)
      if (job) {
        const started = Date.now()
        await processVideoJob(job, stopping.signal)
        console.log(`[video] ${job.kind} ${job.id} selesai dalam ${Math.round((Date.now() - started) / 1000)} dtk`)
        continue
      }
    } catch (error) {
      console.error('[video] antrean gagal dibaca:', describeError(error))
    }
    await sleep(IDLE_MS)
  }
}

async function sweepLoop(): Promise<void> {
  while (!stopping.signal.aborted) {
    try { await sweepVideoFiles() } catch (error) { console.error('[video] pembersihan berkas gagal:', describeError(error)) }
    await sleep(SWEEP_MS)
  }
}

/** Posts planned in Jadwalkan whose video is ready but that weren't made: a restart or a service that was away in between. */
async function planLoop(): Promise<void> {
  while (!stopping.signal.aborted) {
    try { await placeLeftPlans() } catch (error) { console.error('[video] rencana posting gagal dibaca:', describeError(error)) }
    await sleep(PLAN_MS)
  }
}

/** Viral di TikTok: collected here because the searcher answers on this machine only. */
/** One session for a whole run, so two refusals in a row end the fetching. */
function readTikTokFilm(): ReadFilm {
  const tiktok = tikTokSession(stopping.signal)
  return (trend) => readFilm(trend, tiktok, AbortSignal.any([stopping.signal, AbortSignal.timeout(READ_MS)]))
}

async function trendLoop(): Promise<void> {
  if (!process.env.TIKTOK_SEARCH_SOCKET?.trim()) return
  while (!stopping.signal.aborted) {
    try {
      if ((await getAppSettings()).videoAccess !== 'off' && await tikTokRunDue()) {
        console.log(`[tren-tiktok] ${await collectTikTokTrends(readTikTokFilm(), stopping.signal)} video baru di daftar`)
      }
    } catch (error) {
      console.error('[tren-tiktok] pengumpulan gagal:', describeError(error))
    }
    await sleep(TREND_CHECK_MS)
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stopping.abort(new Error('worker berhenti')))

console.log('[video] berjalan: render/subtitle, naskah, reel, suara, gambar AI, hapus latar, dan berkas; satu kerja berat pada satu waktu')
void Promise.all([jobLoop(['render', 'subtitle']), jobLoop(['script']), jobLoop(['reel']), jobLoop(['voice']), jobLoop(['image']), jobLoop(['cutout']), jobLoop(['media', 'import']), sweepLoop(), planLoop(), trendLoop()]).then(() => console.log('[video] berhenti'))
