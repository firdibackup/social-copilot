import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { ffmpegPath, run } from './ffmpeg'
import { hasQr } from './qr'

// "https://uji.test"
const CODE = [
  '.......................',
  '.#######....#..#######.',
  '.#.....#.##.##.#.....#.',
  '.#.###.#..#.#..#.###.#.',
  '.#.###.#.##..#.#.###.#.',
  '.#.###.#...##..#.###.#.',
  '.#.....#.#####.#.....#.',
  '.#######.#.#.#.#######.',
  '...........###.........',
  '.#####.####.###.#.#.#..',
  '.#...#....##..########.',
  '....##.##.#.#####..##..',
  '.###.....###.##..###...',
  '.......#....####.##..#.',
  '.........####.#.####.#.',
  '.#######.#.####.#..##..',
  '.#.....#...#..#.####...',
  '.#.###.#.####..####....',
  '.#.###.#.###...#.#.##..',
  '.#.###.#.#.#.#.##..#...',
  '.#.....#.#..###..###...',
  '.#######.##....##.#.#..',
  '.......................',
]
let dir = ''
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'qr-')) })
afterAll(() => rm(dir, { recursive: true }))

it('finds a QR code in a corner of a picture, and none in a picture without one', async () => {
  const code = await sharp(Buffer.from(CODE.join('').replace(/./g, (dot) => (dot === '#' ? '\0' : '\xff')), 'latin1'), { raw: { width: 23, height: 23, channels: 1 } })
    .resize(230, 230, { kernel: 'nearest' }).png().toBuffer()
  const photo = sharp({ create: { width: 1080, height: 1920, channels: 3, background: '#9a7b5f' } })
  const [plain, marked] = [join(dir, 'polos.jpg'), join(dir, 'qr.jpg')]
  await photo.clone().jpeg().toFile(plain)
  await photo.clone().composite([{ input: code, left: 700, top: 1500 }]).jpeg().toFile(marked)
  const { signal } = new AbortController()
  expect([await hasQr(plain, 'image', signal), await hasQr(marked, 'image', signal)]).toEqual([false, true])

  const film = async (name: string, parts: [string, number][]) => {
    const path = join(dir, name)
    await run(ffmpegPath(), [...parts.flatMap(([still, seconds]) => ['-loop', '1', '-t', String(seconds), '-i', still]), '-filter_complex', `${parts.map((_, i) => `[${i}:v]`).join('')}concat=n=${parts.length}`, '-r', '10', '-pix_fmt', 'yuv420p', path], { signal, timeoutMs: 60_000 })
    return hasQr(path, 'video', signal)
  }
  expect([await film('polos.mp4', [[plain, 1]]), await film('tengah.mp4', [[plain, 4], [marked, 3]]), await film('pendek.mp4', [[marked, 0.6]])]).toEqual([false, true, true])
}, 60_000)
