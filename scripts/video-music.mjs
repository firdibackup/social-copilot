// The free music of the video editor: fetches the CC0 tracks below, checks that they are still the files whose licence was
// read (SHA-256), evens out their loudness, stores them in the video bucket and writes src/lib/video/music-library.json.
// Licences and their proof: Shared/carousely/video-editor/riset/musik.csv. Run once per Supabase, safe to run again:
//   node --env-file=.env.local scripts/video-music.mjs
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LOUDNESS = -16
const WAVE_POINTS = 300

// id, title, creator, label (video.json audioPanel.labels), page, file, path inside a zip, sha256, measured loudness (LUFS)
const TRACKS = [
  ['mus-01', 'A cup of tea', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/A%20cup%20of%20tea_0.mp3', '', '03f8128bfa193e9fee5f0647f189baeb7adbf2a1f7b0fecf849ad57e6355091c', -14.1],
  ['mus-02', 'Cue', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Cue_0.mp3', '', 'c97929e1a7b209d0ce24445d33396e3272b4675f50c3d72dbaa315c0152372a4', -15.9],
  ['mus-03', 'Cat caffe', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Cat%20caffe_0.mp3', '', '896b036154c439e0790fa821bf4a5a1d208d17954c8db1b10c72a6d053c7d3d9', -19.8],
  ['mus-04', 'Florist', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Florist_0.mp3', '', 'c68ac934076d05883376badb440d945738b9e075d493e03d4d00e05354945738', -16.3],
  ['mus-05', 'Morning rain', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Morning%20rain_0.mp3', '', '11c9c43be5d3baf5892cd59034ba3c1b690db9a4b986070530597d0afaa12306', -20.7],
  ['mus-06', 'Countryside', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Countryside_0.mp3', '', 'db4ecc6a540b08cfb8cc95c0703ee8616801db9d588f33686f9743f50955e442', -18.3],
  ['mus-07', 'Oceanside', 'TAD', 'lofi', 'https://opengameart.org/content/lofi-compilation', 'https://opengameart.org/sites/default/files/Oceanside_0.mp3', '', 'deff92ce46a101ee4ded838de9afcfcb99d6d8f4d227a483a5000d91684d69f6', -15.3],
  ['mus-08', '8bit Bossa', 'Joth', 'bossa', 'https://opengameart.org/content/bossa-nova', 'https://opengameart.org/sites/default/files/8bit%20Bossa.mp3', '', '0ee835fd279ac5fa15f9346744cbafc2ba800c1c0671b78ca9abe2b4353402f7', -17.7],
  ['mus-09', 'Next to You', 'Joth', 'instrumental', 'https://opengameart.org/content/next-to-you', 'https://opengameart.org/sites/default/files/Next%20to%20You.mp3', '', '95d620e1ad7bd7c73366979e384f172be21ebc5fe68bdc1af3908faf8a7c7b44', -22.9],
  ['mus-10', 'Buy Something!', 'CleytonKauffman', 'bossa', 'https://opengameart.org/content/shop-theme', 'https://opengameart.org/sites/default/files/shop_theme.zip', 'shop_theme/Buy Something!.mp3', '7d79e311b25c81a1b1baa05e3c86dab661edc2fce498f9903effc0612ca963bb', -14.9],
  ['mus-11', 'Snowfall', 'Kistol', 'instrumental', 'https://opengameart.org/content/snowfall', 'https://opengameart.org/sites/default/files/Snowfall_0.ogg', '', '76c3e85ea456057fa4a0314b64e2f7ef583d98bf94f0c44641b899d0f52da82a', -20.2],
  ['mus-12', 'Snowfall (Looped ver.)', 'Kistol', 'instrumental', 'https://opengameart.org/content/snowfall', 'https://opengameart.org/sites/default/files/Snowfall%20%28Looped%20ver.%29_0.ogg', '', '803113b1ee1c9b9ee638b1b1ffd9553fa973759595c12c452bd9090bb58e4651', -20.2],
  ['mus-13', 'Happy Lullaby', 'cynicmusic', 'cheerful', 'https://opengameart.org/content/happy-lullaby-song17', 'https://opengameart.org/sites/default/files/song17.mp3', '', '9fa0b0e96860eace536fa36f4e9c2c1284db894a8df3cdaa19ddae429b1bfd42', -12.5],
  ['mus-14', 'Piano Loop', 'extenz', 'piano', 'https://opengameart.org/content/emotional-piano-loop', 'https://opengameart.org/sites/default/files/Piano%20Loop.wav', '', '6280cf2a20c9d941ddb012656143c53044f32bed54c2a0d1411a3fdfbbbcad6d', -28.3],
  ['mus-15', 'Happy Adventure', 'TinyWorlds', 'cheerful', 'https://opengameart.org/content/happy-adventure-loop', 'https://opengameart.org/sites/default/files/happy_adveture.mp3', '', '50aa6a32625fe8565403a0c8ceb772d7fb500b9267d0019eacfe0fc742b6c73d', -17.8],
  ['mus-16', 'Where Was I', 'yd', 'instrumental', 'https://opengameart.org/content/where-was-i', 'https://opengameart.org/sites/default/files/WereWasI_0.ogg', '', 'cb52cc2226123233303bb7ea5f49857d818b8d70cddfb76331bf48ca2c39374e', -19.0],
  ['mus-17', 'Inspiration', 'pauliuw', 'instrumental', 'https://opengameart.org/content/instrumental-music3', 'https://opengameart.org/sites/default/files/inspiration.mp3', '', '30082ed9fe27e1df007d0d152ac3b2931518b7135e0556a346580ebec4cea0e5', -13.2],
  ['mus-18', 'The Field of Dreams', 'pauliuw', 'instrumental', 'https://opengameart.org/content/the-field-of-dreams', 'https://opengameart.org/sites/default/files/the_field_of_dreams.mp3', '', '103a7032a49be7e8399c5cb771f7759eac9ac1a0d2bf227f41fff42ad8d78194', -23.4],
  ['mus-19', 'Talking Cute Chiptune', 'Pro Sensory', 'chiptune', 'https://opengameart.org/content/talking-cute-chiptune', 'https://opengameart.org/sites/default/files/TalkingCuteChiptune_0.mp3', '', 'b1062ac8b941900801b67f3dd73575507e617b9d763b206d87577910de4f0a80', -14.1],
  ['mus-20', 'Magic Space', 'CodeManu', 'electronic', 'https://opengameart.org/content/magic-space', 'https://opengameart.org/sites/default/files/magic%20space.mp3', '', '4b64e483ed54fd2a35b90c47d79403ac72480116bb7c58c958a2a2e7a568da81', -13.7],
]

const { NEXT_PUBLIC_SUPABASE_URL: site, SUPABASE_SERVICE_ROLE_KEY: key, FFMPEG_PATH: ffmpeg = 'ffmpeg', FFPROBE_PATH: ffprobe = 'ffprobe' } = process.env
if (!site || !key) throw new Error('Alamat atau kunci Supabase belum diisi.')

async function track([id, title, creator, label, source, url, inZip, sha256, loudness], dir) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`${id}: ${response.status}`)
  let bytes = Buffer.from(await response.arrayBuffer())
  if (inZip) {
    const zip = join(dir, `${id}.zip`)
    await writeFile(zip, bytes)
    bytes = (await run('unzip', ['-p', zip, inZip], { encoding: 'buffer', maxBuffer: 50 * 1024 * 1024 })).stdout
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${id}: isi file berubah sejak lisensinya diperiksa`)
  const [raw, file] = [join(dir, id), join(dir, `${id}.m4a`)]
  await writeFile(raw, bytes)
  await run(ffmpeg, ['-v', 'error', '-y', '-i', raw, '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-af', `volume=${LOUDNESS - loudness}dB,alimiter=limit=0.89:level=false`,
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', file])
  const seconds = Number((await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).stdout)
  const samples = (await run(ffmpeg, ['-v', 'error', '-i', file, '-ac', '1', '-ar', '4000', '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024 })).stdout
  const each = samples.length / 2 / WAVE_POINTS
  const peaks = Array.from({ length: WAVE_POINTS }, (_, point) => {
    let peak = 0
    for (let at = Math.floor(point * each); at < Math.floor((point + 1) * each); at++) peak = Math.max(peak, Math.abs(samples.readInt16LE(at * 2)))
    return peak
  })
  const loudest = Math.max(...peaks, 1)
  const upload = await fetch(`${site}/storage/v1/object/video/library/${id}.m4a`, {
    method: 'POST', headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'audio/mp4', 'x-upsert': 'true', 'cache-control': 'max-age=31536000' }, body: await readFile(file),
  })
  if (!upload.ok) throw new Error(`${id}: Storage ${upload.status}`)
  console.log(id, title, `${seconds.toFixed(1)} dtk`)
  return { id, title, creator, label, source, calm: label === 'lofi', durationMs: Math.floor(seconds * 1000), bytes: (await stat(file)).size, waveform: peaks.map((peak) => Math.round(100 * peak / loudest)) }
}

const dir = await mkdtemp(join(tmpdir(), 'musik-'))
try {
  const library = []
  for (let next = 0; next < TRACKS.length; next += 4) library.push(...await Promise.all(TRACKS.slice(next, next + 4).map((one) => track(one, dir))))
  await writeFile(new URL('../src/lib/video/music-library.json', import.meta.url), `[\n${library.map((one) => `  ${JSON.stringify(one)}`).join(',\n')}\n]\n`)
} finally {
  await rm(dir, { recursive: true, force: true })
}
