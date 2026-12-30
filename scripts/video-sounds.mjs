// The songs and sound effects of the video editor, drawn by scripts/video-sounds (code of an MIT project, see
// LICENSE-CANCUT.txt there). Three steps; the first two were done once and their result is kept in
// src/lib/video/sound-library.json, so only the last is needed for another Supabase:
//   1. In scripts/video-sounds: rustc -O --edition 2021 main.rs -o render && ./render <wav>
//   2. node scripts/video-sounds.mjs make <wav> <m4a>     evens out the loudness, encodes, writes sound-library.json
//   3. node --env-file=.env.local scripts/video-sounds.mjs upload <m4a>     safe to run again: skips what is stored
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LIBRARY = new URL('../src/lib/video/sound-library.json', import.meta.url)
const { FFMPEG_PATH: ffmpeg = 'ffmpeg', NEXT_PUBLIC_SUPABASE_URL: site, SUPABASE_SERVICE_ROLE_KEY: key } = process.env

/** A song plays under a voice like the CC0 tracks do; a sound effect is only turned down where it would be louder than speech. */
const SONG_LUFS = -16
const SFX_MOMENTARY = -14
const PEAK_DB = -1.5

/** The groups and moods of musik.rs, by their key in video.json audioPanel.labels. */
const LABELS = {
  Transisi: 'transition', Antarmuka: 'interface', Komedi: 'comedy', Alam: 'nature', Sekitar: 'around', Aksi: 'action', Suasana: 'mood',
  'Lo-Fi': 'lofi', Pop: 'pop', EDM: 'edm', Sinematik: 'cinematic', Tenang: 'calm', 'Hip-hop': 'hiphop', Ceria: 'cheerful', Retro: 'retro', Sendu: 'sad', Tegang: 'tense', Akustik: 'acoustic', Pesta: 'party',
}
/** The sound effects in English, in the order of musik.rs. */
const ENGLISH = ['Short whoosh', 'Long whoosh', 'Whoosh down', 'Double whoosh', 'Swish', 'Riser', 'Downer', 'Bass drop', 'Cinematic boom', 'Tape stop', 'Record scratch',
  'Click', 'Soft click', 'Pop', 'Pop burst', 'Ding', 'Ding dong', 'Notification', 'Incoming message', 'Success', 'Fail', 'Wrong answer', 'Countdown', 'Long beep', 'Typing', 'Camera shutter',
  'Boing', 'Slide whistle up', 'Slide whistle down', 'Jump', 'Coin', 'Level up', 'Losing', 'Ba dum tss', 'Quack', 'Bubbles', 'Toy horn',
  'Rain', 'Heavy rain', 'Thunder', 'Wind', 'Waves', 'Water drops', 'Campfire', 'Crickets', 'Birds',
  'Applause', 'Crowd cheer', 'Door knock', 'Footsteps', 'Clock ticking', 'Alarm', 'Old telephone', 'Siren', 'Bell',
  'Punch', 'Sword slash', 'Explosion', 'Laser', 'Laser burst', 'Engine start', 'Glass breaking', 'Electric shock',
  'Heartbeat', 'Eerie', 'Surprise', 'Magic sparkle', 'Drum roll', 'Victory fanfare', 'TV static', 'Digital glitch']

/** Loudness in LUFS (whole file, and its loudest 400 ms) and the true peak in dB. */
async function measure(file) {
  const { stderr } = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', 'apad=whole_dur=1,ebur128=peak=true:framelog=verbose:metadata=1,ametadata=print:key=lavfi.r128.M:file=-', '-f', 'null', '-'], { maxBuffer: 50 * 1024 * 1024 })
    .then((out) => ({ stderr: `${out.stderr}\n${out.stdout}` }))
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'))
  return {
    lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)[1]),
    peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)[1]),
    loudest: Math.max(...[...stderr.matchAll(/lavfi\.r128\.M=(-?[\d.]+)/g)].map((hit) => Number(hit[1]))),
  }
}

async function make([id, title, group], index, from, to) {
  const song = id.startsWith('lagu-')
  const [raw, file] = [join(from, `${id}.wav`), join(to, `${id}.m4a`)]
  const before = await measure(raw)
  const gain = song ? SONG_LUFS - before.lufs : Math.min(0, SFX_MOMENTARY - before.loudest)
  const encode = async (down) => {
    await run(ffmpeg, ['-v', 'error', '-y', '-i', raw, '-map_metadata', '-1', '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${(10 ** (PEAK_DB / 20)).toFixed(3)}:level=false:attack=1,volume=${-down}dB`,
      '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-bitexact', file])
    return measure(file)
  }
  let after = await encode(0)
  // AAC overshoots on a click: that one is stored a little softer, so it never breaks up.
  if (after.peak > -0.5) after = await encode(after.peak + 1)
  if (after.peak > 0) throw new Error(`${id}: puncak ${after.peak} dB, suaranya pecah`)
  const samples = (await run(ffmpeg, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024 })).stdout
  const points = song ? 300 : 100
  const each = samples.length / 2 / points
  const peaks = Array.from({ length: points }, (_, point) => {
    let peak = 0
    for (let at = Math.floor(point * each); at < Math.floor((point + 1) * each); at++) peak = Math.max(peak, Math.abs(samples.readInt16LE(at * 2)))
    return peak
  })
  const loudest = Math.max(...peaks, 1)
  const bytes = await readFile(file)
  console.log([id, title, before.lufs, before.peak, '->', after.lufs, after.loudest, after.peak].join('\t'))
  return {
    id, kind: song ? 'music' : 'sfx', title, titleEn: song ? title : ENGLISH[index], label: LABELS[group],
    // The bytes of the WAV, not the M4A: that one ends in up to 21 ms of silence.
    durationMs: Math.floor(((await readFile(raw)).length - 44) / 192), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), waveform: peaks.map((peak) => Math.round(100 * peak / loudest)),
  }
}

async function upload({ id, sha256, bytes: size }, folder) {
  const bytes = await readFile(join(folder, `${id}.m4a`))
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${id}: bukan berkas dari sound-library.json`)
  const path = `${site}/storage/v1/object/video/library/${id}.m4a`
  const headers = { apikey: key, authorization: `Bearer ${key}` }
  const known = await fetch(path, { method: 'HEAD', headers })
  if (known.ok && Number(known.headers.get('content-length')) === size) return false
  const stored = await fetch(path, { method: 'POST', headers: { ...headers, 'content-type': 'audio/mp4', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: bytes })
  if (!stored.ok) throw new Error(`${id}: Storage ${stored.status}`)
  return true
}

/** `work` for each of them, two at a time: the web server that does this has two cores. */
async function pairs(all, work) {
  const done = []
  for (let next = 0; next < all.length; next += 2) done.push(...await Promise.all(all.slice(next, next + 2).map((one, at) => work(one, next + at))))
  return done
}

const [step, from, to] = process.argv.slice(2)
if (step === 'make' && from && to) {
  await mkdir(to, { recursive: true })
  const list = (await readFile(join(from, 'daftar.tsv'), 'utf8')).trim().split('\n').map((line) => line.split('\t'))
  if (list.filter(([id]) => id.startsWith('sfx-')).length !== ENGLISH.length) throw new Error('Nama Inggris tidak sebanyak efek suaranya.')
  const library = await pairs(list, (one, index) => make(one, index, from, to))
  await writeFile(LIBRARY, `[\n${library.map((one) => `  ${JSON.stringify(one)}`).join(',\n')}\n]\n`)
} else if (step === 'upload' && from) {
  if (!site || !key) throw new Error('Alamat atau kunci Supabase belum diisi.')
  const sent = await pairs(JSON.parse(await readFile(LIBRARY, 'utf8')), (one) => upload(one, from))
  console.log(`${sent.filter(Boolean).length} dikirim, ${sent.filter((one) => !one).length} sudah ada`)
} else throw new Error('Pakai: video-sounds.mjs make <wav> <m4a>, atau: video-sounds.mjs upload <m4a>')
