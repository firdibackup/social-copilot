import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BadMediaFile, convertAudio, convertVideo, ffmpegPath, ffprobePath, probe, run, silentCopy, waveform } from './ffmpeg'

// Real files through the real program: a mock would only prove our idea of FFmpeg's answers.
const available = spawnSync(ffmpegPath(), ['-version']).status === 0
let dir = ''
const at = (name: string) => join(dir, name)
const make = (...args: string[]) => run(ffmpegPath(), ['-y', '-loglevel', 'error', ...args])

beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'video-uji-')) })
afterAll(() => rm(dir, { recursive: true, force: true }))

it('hides the app\'s keys from the programs that read files of strangers', async () => {
  process.env.KUNCI_UJI = 'rahasia'
  const seen = (await run(process.execPath, ['-p', 'Object.keys(process.env).join(" ")'])).toString().trim().split(' ')
  delete process.env.KUNCI_UJI
  expect(seen).toContain('PATH')
  expect(seen).not.toContain('KUNCI_UJI')
})

describe.skipIf(!available).concurrent('ffmpeg', () => {
  it('takes the sound out of a film and never writes more than it may', async () => {
    await make('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=duration=6', '-c:v', 'libx264', '-preset', 'ultrafast', at('bunyi.mp4'))
    await silentCopy(at('bunyi.mp4'), at('sunyi.mp4'), 60_000, 100 * 1024 * 1024)
    expect(await probe(at('sunyi.mp4'))).toMatchObject({ kind: 'video', width: 1280, hasAudio: false })
    await silentCopy(at('bunyi.mp4'), at('potong.mp4'), 60_000, 300_000)
    const [whole, cut] = (await Promise.all(['sunyi.mp4', 'potong.mp4'].map((name) => stat(at(name))))).map((file) => file.size)
    expect(cut).toBeLessThan(whole / 2)
    await silentCopy(at('bunyi.mp4'), at('nanti.mp4'), 60_000, 100 * 1024 * 1024, undefined, 5000)
    const later = await probe(at('nanti.mp4'))
    expect(later.durationMs).toBeGreaterThan(0)
    expect(later.durationMs).toBeLessThan(6000)
  }, 60_000)

  it('turns a big 60 fps film with sound into the render copy, the light copy and a poster', async () => {
    await make('-f', 'lavfi', '-i', 'testsrc2=size=2560x1440:rate=60:duration=1', '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-shortest', at('besar.mp4'))
    const info = await probe(at('besar.mp4'))
    expect(info).toMatchObject({ kind: 'video', width: 2560, height: 1440, hasAudio: true, hdr: false })
    const seen: number[] = []
    await convertVideo(at('besar.mp4'), info, { file: at('a.mp4'), proxy: at('p.mp4'), poster: at('p.jpg') }, 60_000, { onProgress: (value) => seen.push(value) })
    expect(await probe(at('a.mp4'))).toMatchObject({ width: 1920, height: 1080, hasAudio: true })
    expect(await probe(at('p.mp4'))).toMatchObject({ width: 854, height: 480 })
    expect(seen.at(-1)).toBeGreaterThan(0.9)
    for (const copy of ['a.mp4', 'p.mp4']) {
      const labels = await run(ffprobePath(), ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=color_range,color_space,color_transfer,color_primaries', '-of', 'csv=p=0', at(copy)])
      expect(labels.toString().trim()).toBe('tv,bt709,bt709,bt709')
    }
  }, 60_000)

  it('cuts at the limit, and reads a phone clip lying on its side as standing', async () => {
    await make('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2', '-c:v', 'libx264', '-preset', 'ultrafast', at('datar.mp4'))
    await make('-display_rotation', '90', '-i', at('datar.mp4'), '-c', 'copy', at('tegak.mp4'))
    const info = await probe(at('tegak.mp4'))
    expect(info).toMatchObject({ width: 360, height: 640, hasAudio: false })
    await convertVideo(at('tegak.mp4'), info, { file: at('t.mp4'), proxy: at('tp.mp4'), poster: at('t.jpg') }, 1500)
    const done = await probe(at('t.mp4'))
    expect(done).toMatchObject({ width: 360, height: 640, hasAudio: false })
    expect(done.durationMs).toBeLessThanOrEqual(1600)
  }, 60_000)

  it('leaves out what comes before the chosen start, picture and sound alike', async () => {
    await make('-f', 'lavfi', '-i', 'color=red:size=320x568:rate=30:duration=1', '-f', 'lavfi', '-i', 'color=blue:size=320x568:rate=30:duration=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1',
      '-f', 'lavfi', '-i', 'sine=duration=1', '-filter_complex', '[0][2][1][3]concat=n=2:v=1:a=1', '-c:v', 'libx264', '-preset', 'ultrafast', at('dua.mp4'))
    const info = await probe(at('dua.mp4'))
    await convertVideo(at('dua.mp4'), { ...info, durationMs: 1000 }, { file: at('d.mp4'), proxy: at('dp.mp4'), poster: at('d.jpg') }, 60_000, { startMs: 1000 })
    await convertAudio(at('dua.mp4'), at('d.m4a'), 60_000, { startMs: 1000 })
    const [red, , blue] = (await sharp(at('d.jpg')).stats()).channels.map((channel) => channel.mean)
    expect(blue).toBeGreaterThan(red + 150)
    for (const file of ['d.mp4', 'd.m4a']) {
      const { durationMs } = await probe(at(file))
      expect(Math.abs(durationMs - 1000), file).toBeLessThan(100)
      expect(Math.min(...(await waveform(at(file), durationMs)).slice(2, 15)), file).toBeGreaterThan(80)
    }
  }, 60_000)

  it('hears where a sound is loud and where it is silent', async () => {
    await make('-f', 'lavfi', '-i', 'sine=duration=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1', '-filter_complex', '[0][1]concat=n=2:v=0:a=1', at('s.wav'))
    await convertAudio(at('s.wav'), at('s.m4a'), 60_000)
    const info = await probe(at('s.m4a'))
    expect(info.kind).toBe('audio')
    const wave = await waveform(at('s.m4a'), info.durationMs)
    expect(Math.min(...wave.slice(2, 15))).toBeGreaterThan(80)
    expect(Math.max(...wave.slice(25))).toBeLessThan(5)
  }, 60_000)

  it('refuses text, and a playlist that would open other files, whatever they are called', async () => {
    await writeFile(at('teks.mp4'), 'bukan video')
    await expect(probe(at('teks.mp4'))).rejects.toBeInstanceOf(BadMediaFile)
    await writeFile(at('daftar.mp4'), `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nfile:///etc/hosts\n#EXT-X-ENDLIST\n`)
    await expect(probe(at('daftar.mp4'))).rejects.toBeInstanceOf(BadMediaFile)
    await writeFile(at('gabung.mp4'), `ffconcat version 1.0\nfile 'besar.mp4'\n`)
    await expect(probe(at('gabung.mp4'))).rejects.toBeInstanceOf(BadMediaFile)
  }, 30_000)

  it('stops at once when it is cancelled', async () => {
    const stop = new AbortController()
    setTimeout(() => stop.abort(new Error('batal')), 300)
    const started = Date.now()
    await expect(run(ffmpegPath(), ['-re', '-f', 'lavfi', '-i', 'testsrc2=duration=30', '-f', 'null', '-'], { signal: stop.signal })).rejects.toThrow('batal')
    expect(Date.now() - started).toBeLessThan(5000)
  }, 30_000)
})
