import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ffmpeg, probe, queueFlagsFor } from './media'
import { makeProxy, normalizeVideo } from './tools'

describe('queueFlagsFor', () => {
  it('asks only FFmpeg 7 and later for a short queue, older ones stop on that option', () => {
    const flags = ['-thread_queue_size', '1']
    expect(queueFlagsFor('ffmpeg version 9.0.2 Copyright')).toEqual(flags)
    expect(queueFlagsFor('ffmpeg version n8.1.4-49-gaa9f7a5289-20261226 Copyright')).toEqual(flags)
    expect(queueFlagsFor('ffmpeg version 7.0.2-static Copyright')).toEqual(flags)
    expect(queueFlagsFor('ffmpeg version 6.1.1-3ubuntu5 Copyright')).toEqual([])
    expect(queueFlagsFor('ffmpeg version 4.4.2-0ubuntu0.22.04.1')).toEqual([])
    expect(queueFlagsFor('ffmpeg version N-118000-g0123abc')).toEqual([])
  })
})

describe('normalizeVideo colours', () => {
  it.each([['bt601', 5], ['bt709', 2]] as const)('turns a half-tagged %s upload into fully tagged BT.709 with the same red', async (matrix, tag) => {
    const dir = await mkdtemp(join(tmpdir(), 'video-colour-'))
    try {
      const source = join(dir, 'source.mp4')
      await ffmpeg([
        '-f', 'lavfi', '-i', 'color=c=0xB73323:s=1280x720:d=0.5:r=30,format=rgb24',
        '-vf', `scale=out_color_matrix=${matrix}:out_range=tv,format=yuv420p`,
        '-c:v', 'libx264', '-crf', '12', '-bsf:v', `h264_metadata=matrix_coefficients=${tag}`, source,
      ])
      for (const [name, make] of [['file', normalizeVideo], ['proxy', makeProxy]] as const) {
        const out = join(dir, `${name}.mp4`)
        await make(source, out)
        expect(await probe(out)).toMatchObject({ colorSpace: 'bt709', colorTransfer: 'bt709' })
        const { stdout } = await ffmpeg(['-v', 'error', '-i', out, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709,format=rgb24', '-f', 'rawvideo', 'pipe:1'])
        ;[183, 51, 35].forEach((value, channel) => expect(Math.abs(stdout[channel] - value)).toBeLessThanOrEqual(3))
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
