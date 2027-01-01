// The sound effects and moving backgrounds of the video editor (owner's asset pack, 29 Dec 2026). What is in it, with the
// SHA-256 of every file as it was checked, stands in video-stock-sources.json; the files were fetched from the owner's
// Drive folder and are named by their Drive id. Two steps, so production gets exactly the files that were tested:
//   node --conditions=react-server --import tsx scripts/video-stock.mts prepare <downloaded files> <out>
//     evens out loudness, cuts silence, converts, and writes src/lib/video/stock-library.json
//   node --conditions=react-server --env-file=.env.local --import tsx scripts/video-stock.mts upload <out>
//     stores the files in the video bucket of that Supabase; safe to run again
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { VIDEO_MAX_MS } from '../src/lib/video/doc'
import { convertAudio, convertVideo, ffmpeg, poster, probe, SAFE_INPUT, waveform } from '../src/lib/video/ffmpeg'
import { stockFiles, type StockEntry } from '../src/lib/video/stock-files'
import { storeVideoFile, uploadedObject } from '../src/lib/video/storage'

interface Source { id: string; kind: 'audio' | 'video'; group: string; title: { id: string; en: string }; drive: string; sha256: string; loudness?: number | null; peak?: number }

const LIBRARY = new URL('../src/lib/video/stock-library.json', import.meta.url)
const LOUDNESS = -18
/** A background shorter than this plays forward and back until it is about as long, so it can lie under a whole scene. */
const LOOP_MS = 10_000
const SILENCE = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02'

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** To about the same loudness; a very short sound has none, so there the peak decides. The limiter takes at most 5 dB. */
const gainOf = ({ loudness, peak = 0 }: Source) => Math.min(24, loudness == null ? -3 - peak : Math.min(LOUDNESS - loudness, 4 - peak))

async function prepareSound(source: Source, raw: string, dir: string) {
  const [even, out] = [join(dir, `${source.id}.wav`), join(dir, `${source.id}.m4a`)]
  await ffmpeg([...SAFE_INPUT, '-i', raw, '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-t', String(VIDEO_MAX_MS / 1000), '-af',
    `volume=${gainOf(source).toFixed(1)}dB,alimiter=limit=0.89:level=false,${SILENCE},areverse,${SILENCE},areverse,apad=whole_dur=0.15`,
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', even])
  await convertAudio(even, out, VIDEO_MAX_MS)
  const { durationMs } = await probe(out)
  await rm(even)
  return { durationMs, width: null, height: null, bytes: (await stat(out)).size, waveform: await waveform(out, durationMs) }
}

async function prepareBackground(source: Source, raw: string, dir: string) {
  const out = { file: join(dir, `${source.id}.mp4`), proxy: join(dir, `${source.id}-proxy.mp4`), poster: join(dir, `${source.id}-poster.jpg`) }
  let input = raw
  const { durationMs } = await probe(raw)
  if (durationMs < LOOP_MS) {
    input = join(dir, `${source.id}-loop.mp4`)
    const there = join(dir, `${source.id}-there.mp4`)
    await ffmpeg([...SAFE_INPUT, '-i', raw, '-filter_complex', '[0:v:0]fps=30,scale=1080:-2,split[a][b];[b]reverse[r];[a][r]concat=n=2[v]', '-map', '[v]', '-an',
      '-c:v', 'libx264', '-crf', '8', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', there])
    await ffmpeg(['-stream_loop', String(Math.ceil(LOOP_MS / (durationMs * 2)) - 1), ...SAFE_INPUT, '-i', there, '-map', '0:v:0', '-c', 'copy', input])
    await rm(there)
  }
  await convertVideo(input, { ...await probe(input), hasAudio: false }, out, VIDEO_MAX_MS)
  await poster(out.file, out.poster, 1000)
  if (input !== raw) await rm(input)
  const { durationMs: length, width, height, hasAudio } = await probe(out.file)
  if (hasAudio) throw new Error('masih bersuara')
  return { durationMs: length, width, height, bytes: (await stat(out.file)).size, waveform: null }
}

async function prepare(rawDir: string, outDir: string) {
  await mkdir(outDir, { recursive: true })
  const sources = JSON.parse(await readFile(new URL('./video-stock-sources.json', import.meta.url), 'utf8')) as Source[]
  const lines: string[] = []
  for (const source of sources) {
    const raw = join(rawDir, source.drive)
    const done = join(outDir, `${source.id}.json`)
    let line = await readFile(done, 'utf8').catch(() => null)
    if (!line) {
      if (await sha256(raw) !== source.sha256) throw new Error(`${source.id}: isi file berbeda dari yang diperiksa`)
      const facts = await (source.kind === 'audio' ? prepareSound : prepareBackground)(source, raw, outDir).catch((error: Error) => { throw new Error(`${source.id}: ${error.message}`) })
      line = JSON.stringify({ id: source.id, kind: source.kind, group: source.group, title: source.title, ...facts })
      await writeFile(`${done}.part`, line)
      await rename(`${done}.part`, done)
      console.log(source.id, facts.durationMs, facts.bytes)
    }
    lines.push(`  ${line}`)
  }
  await writeFile(LIBRARY, `[\n${lines.join(',\n')}\n]\n`)
}

async function upload(outDir: string) {
  const entries = JSON.parse(await readFile(LIBRARY, 'utf8')) as StockEntry[]
  const files = entries.flatMap((entry) => {
    if (entry.kind === 'audio') return [{ path: stockFiles(entry).file, disk: `${entry.id}.m4a`, type: 'audio/mp4', bytes: entry.bytes }]
    const { file, proxy, poster: still } = stockFiles(entry)
    return [{ path: file, disk: `${entry.id}.mp4`, type: 'video/mp4', bytes: entry.bytes }, { path: proxy!, disk: `${entry.id}-proxy.mp4`, type: 'video/mp4', bytes: null },
      { path: still!, disk: `${entry.id}-poster.jpg`, type: 'image/jpeg', bytes: null }]
  })
  let sent = 0
  for (let next = 0; next < files.length; next += 4) await Promise.all(files.slice(next, next + 4).map(async ({ path, disk, type, bytes }) => {
    const { size } = await stat(join(outDir, disk))
    if (bytes !== null && size !== bytes) throw new Error(`${disk}: bukan file yang tercatat di stock-library.json`)
    if ((await uploadedObject(path))?.bytes === size) return
    await storeVideoFile(path, join(outDir, disk), type)
    if ((await uploadedObject(path))?.bytes !== size) throw new Error(`${path}: ukuran di Storage berbeda`)
    sent++
  }))
  console.log(`${files.length} file lengkap di Storage, ${sent} baru dikirim`)
}

const [step, first, second] = process.argv.slice(2)
if (step === 'prepare' && first && second) await prepare(first, second)
else if (step === 'upload' && first) await upload(first)
else throw new Error('Pakai: video-stock.mts prepare <asal> <hasil> | upload <hasil>')
