/** Whether a file is what Instagram takes as a Reel, checked on the file itself. */
import { open } from 'node:fs/promises'
import { VIDEO_MAX_MS } from '../../doc'
import { probe, type Probe, type RunOptions } from './media'

export const REEL_LIMITS = { minMs: 3000, maxMs: VIDEO_MAX_MS + 500, maxBytes: 300 * 1024 * 1024, maxBitrate: 25_000_000, maxWidth: 1920 }

/** The MP4's top boxes in order, and whether the index holds an edit list. */
async function boxes(path: string): Promise<{ order: string[]; editList: boolean }> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const order: string[] = []
    let editList = false
    const header = Buffer.alloc(16)
    for (let at = 0; at + 8 <= size; ) {
      await file.read(header, 0, 16, at)
      let length = header.readUInt32BE(0)
      const type = header.toString('latin1', 4, 8)
      if (length === 1) length = Number(header.readBigUInt64BE(8))
      if (length === 0) length = size - at
      if (length < 8) break
      order.push(type)
      if (type === 'moov' && length < 32 * 1024 * 1024) {
        const moov = Buffer.alloc(length)
        await file.read(moov, 0, length, at)
        editList = moov.includes('edts', 0, 'latin1')
      }
      at += length
    }
    return { order, editList }
  } finally {
    await file.close()
  }
}

export async function checkReelFile(path: string, options: RunOptions = {}): Promise<{ ok: boolean; problems: string[]; info: Probe }> {
  const info = await probe(path, options)
  const { order, editList } = await boxes(path)
  const problems: string[] = []
  const need = (ok: boolean, problem: string) => { if (!ok) problems.push(problem) }
  need(order[0] === 'ftyp', 'not an MP4 file')
  need(order.indexOf('moov') >= 0 && order.indexOf('moov') < order.indexOf('mdat'), 'the index (moov) is not at the front')
  need(!editList, 'has an edit list')
  need(info.videoCodec === 'h264', `video is ${info.videoCodec}, not H.264`)
  need(info.pixFmt === 'yuv420p', `pixel format is ${info.pixFmt}, not yuv420p`)
  need(info.fps >= 23 && info.fps <= 60, `frame rate ${info.fps.toFixed(2)} is outside 23-60`)
  need(info.width <= REEL_LIMITS.maxWidth && info.height <= REEL_LIMITS.maxWidth, `picture ${info.width}x${info.height} is too large`)
  need(info.audioCodec === null || info.audioCodec === 'aac', `audio is ${info.audioCodec}, not AAC`)
  need(info.sampleRate <= 48_000 && info.channels <= 2, `audio is ${info.sampleRate} Hz with ${info.channels} channels`)
  need(info.durationMs >= REEL_LIMITS.minMs && info.durationMs <= REEL_LIMITS.maxMs, `length ${info.durationMs} ms is outside 3-${VIDEO_MAX_MS / 1000} s`)
  need(info.sizeBytes <= REEL_LIMITS.maxBytes, 'larger than 300 MB')
  need(info.bitrate <= REEL_LIMITS.maxBitrate, 'bit rate above 25 Mbps')
  return { ok: problems.length === 0, problems, info }
}
