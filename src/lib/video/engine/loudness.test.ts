import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AudioItem } from '../doc'
import { audioSegments, speechSpans } from './audio'
import { integratedLoudness, loudnessGain, mixDecoded, peakCurve, segmentSource, type Decoded } from './loudness'
import { ffmpeg, output } from './node/media'
import { earlyMs, measureLoudness, mixAudio, mixSamples, TARGET_PEAK } from './node/mix'
import { clip, doc } from './test-doc'
import { changeVoice } from './voice-fx'

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'loudness-'))
  // A mono "voice" with pauses and a stereo "music".
  await ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.12*sin(2*PI*330*t)*gt(mod(t,1),0.3)':s=48000:d=4", '-ac', '1', output(join(dir, 'voice.wav'))])
  await ffmpeg(['-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.2:seed=7:r=48000:d=6', '-ac', '2', output(join(dir, 'music.wav'))])
})
afterAll(() => rm(dir, { recursive: true, force: true }))

/** The channels of a file as the browser decodes them: no downmix or upmix. */
async function decoded(file: string, channels: number): Promise<Decoded> {
  const { stdout } = await ffmpeg(['-v', 'error', '-i', file, '-f', 'f32le', '-ar', '48000', 'pipe:1'])
  const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length))
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]))
}

const item = (over: Partial<AudioItem>): AudioItem => ({
  id: 'a', role: 'voice', assetId: 'voice', startMs: 500, durationMs: 4000, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false, voice: null, ...over,
})
const project = () => doc({
  clips: [clip('c', { durationMs: 6000 })],
  audio: [item({}), item({ id: 'm', role: 'music', assetId: 'music', startMs: 0, durationMs: 6000, volume: 0.6, duck: true, fadeOutMs: 800 })],
})
const files = () => ({
  voice: { kind: 'audio' as const, path: join(dir, 'voice.wav'), hasAudio: true },
  music: { kind: 'audio' as const, path: join(dir, 'music.wav'), hasAudio: true },
})

describe('preview loudness', () => {
  it('mixes what the render mixes, mono voice included', async () => {
    const sources: Record<string, Decoded> = { voice: await decoded(files().voice.path, 1), music: await decoded(files().music.path, 2) }
    const mine = mixDecoded(audioSegments(project()), speechSpans(project()), (id) => sources[id], 6000)
    const theirs = (await mixSamples(project(), files())).samples
    expect(mine.length).toBe(theirs.length)
    let worst = 0
    for (let i = 0; i < mine.length; i++) worst = Math.max(worst, Math.abs(mine[i] - theirs[i]))
    expect(worst).toBeLessThan(0.001)
  })

  it('changes a voice in the render as in the preview', async () => {
    const changed = project()
    changed.audio[0].effect = 'chipmunk'
    const [voice, music] = [await decoded(files().voice.path, 1), await decoded(files().music.path, 2)]
    const heard = changeVoice(segmentSource(voice, audioSegments(changed)[0]), 'chipmunk')
    const sources: Record<string, Decoded> = { voice: [0, 1].map((c) => Float32Array.from(voice[0], (_, i) => heard[i * 2 + c])), music }
    const mine = mixDecoded(audioSegments(changed), speechSpans(changed), (id) => sources[id], 6000)
    const theirs = (await mixSamples(changed, files())).samples
    let worst = 0
    for (let i = 0; i < mine.length; i++) worst = Math.max(worst, Math.abs(mine[i] - theirs[i]))
    expect(worst).toBeLessThan(0.001)
  })

  it('measures like FFmpeg and ends near the rendered loudness', async () => {
    const mix = (await mixSamples(project(), files())).samples
    const raw = join(dir, 'raw.f32')
    await writeFile(raw, Buffer.from(mix.buffer))
    const wav = join(dir, 'raw.wav')
    await ffmpeg(['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', raw, '-c:a', 'pcm_f32le', output(wav)])
    const integrated = integratedLoudness(mix)
    expect(Math.abs(integrated - (await measureLoudness(wav)).integrated)).toBeLessThan(0.3)

    const rendered = await measureLoudness(await mixAudio(project(), files(), dir))
    const gain = loudnessGain(integrated)
    const preview = integratedLoudness(mix.map((value) => value * gain))
    expect(preview).toBeCloseTo(-14, 1)
    expect(Math.abs(preview - rendered.integrated)).toBeLessThan(1)
    console.log(`render ${rendered.integrated.toFixed(2)} LUFS, preview ${preview.toFixed(2)} LUFS, before levelling ${integrated.toFixed(2)}`)
  }, 30_000)

  it('leaves silence alone and keeps peaks under the limit', () => {
    expect(loudnessGain(integratedLoudness(new Float32Array(96_000)))).toBe(1)
    const curve = peakCurve()
    expect(Math.max(...curve)).toBeLessThanOrEqual(10 ** (-1.5 / 20))
    expect(curve[2048 + 1024]).toBeCloseTo(0.5, 3)
  })
})

describe('the rendered sound', () => {
  it('puts back what a speed change plays early', () => {
    expect([earlyMs(1), earlyMs(0.25), earlyMs(0.5), earlyMs(4)]).toEqual([0, 94, 38, 7])
    expect(earlyMs(1.5)).toBeGreaterThan(earlyMs(2))
    expect(earlyMs(1.5)).toBeLessThan(earlyMs(1.25))
  })

  it('renders a mix far over full scale, at the usual loudness and with its peaks held', async () => {
    const loud = join(dir, 'loud.wav')
    await ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.95*sin(2*PI*220*t)':s=48000:d=6", '-ac', '2', output(loud)])
    const stacked = doc({ clips: [clip('c', { durationMs: 6000 })], audio: ['a', 'b', 'c'].map((id) => item({ id, role: 'music', assetId: 'loud', startMs: 0, durationMs: 6000, volume: 2 })) })
    const out = await measureLoudness(await mixAudio(stacked, { loud: { kind: 'audio', path: loud, hasAudio: true } }, dir))
    expect(out.integrated).toBeCloseTo(-14, 0)
    expect(out.truePeak).toBeLessThanOrEqual(TARGET_PEAK + 0.5)
  }, 60_000)
})
