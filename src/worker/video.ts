// Video worker: `npm run worker:video`. Apart from the other worker, so a render that dies or eats memory never holds up
// slides, chat or publishing. One render at a time; beside it one reel being
// put together (it mostly waits on the AI) and one file or voice that someone in the editor is waiting for.
import { describeError } from '@/lib/errors'
import { processVideoJob, sweepVideoFiles } from '@/lib/video/job-runner'
import { claimVideoJob } from '@/lib/video/jobs'
import type { JobKind } from '@/lib/video/options'

const IDLE_MS = 3_000
const SWEEP_MS = 60 * 60 * 1000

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
      const job = await claimVideoJob(kinds)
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

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stopping.abort(new Error('worker berhenti')))

console.log('[video] berjalan: satu render, satu penyusunan reel, dan satu berkas atau suara sekaligus')
void Promise.all([jobLoop(['render']), jobLoop(['reel']), jobLoop(['voice', 'media', 'import']), sweepLoop()]).then(() => console.log('[video] berhenti'))
