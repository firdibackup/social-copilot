/**
 * Subtitle files, SRT and VTT and plain lines with a time in front, and the filler words among what was said.
 * The reading rules follow CanCut 0.5.2 (src/takarir.rs), MIT License, Copyright (c) 2026 Vexana Digital; the notice
 * is in engine/fx/LICENSE-CANCUT.txt.
 */
import { captionLines, evenWords } from './compose'
import { VIDEO_MAX_MS, type CaptionWord, type VideoDoc } from './doc'
import { cutOut, type Range } from './engine/cut'
import { DOC_LIMITS } from './validate'

/** Longest a line without an end stays, and how long the last one of those does. */
const OPEN_MOST_MS = 6000
const OPEN_LAST_MS = 3000

/** UTF-8, UTF-16 with its mark, or the letters of an old Windows program. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** 1:02, 00:01:02,500, 01:02.50 or 00:01:02:15 (frames, 30 a second), at the start of `line`. */
function stamp(line: string): { ms: number; rest: string } | null {
  const found = /^(\d+(?:[:;]\d+){1,3})(?:[.,](\d+))?/.exec(line)
  if (!found) return null
  const parts = found[1].split(/[:;]/).map(Number)
  const frames = parts.length === 4 ? parts.pop()! / 30 : 0
  const seconds = parts.reduce((sum, part) => sum * 60 + part, 0) + frames + (found[2] ? Number(`0.${found[2]}`) : 0)
  return { ms: Math.round(seconds * 1000), rest: line.slice(found[0].length) }
}

interface Cue { startMs: number; endMs: number | null; text: string }

function cueOf(line: string): Cue | null {
  const from = stamp(line.trim().replace(/^[[(<]+/, ''))
  if (!from) return null
  const arrow = /^\s*(?:-->|->|[–—~-])[\s[(]*/.exec(from.rest)
  const to = arrow && stamp(from.rest.slice(arrow[0].length))
  const text = to ? to.rest.replace(/^[\])>\s]+/, '') : from.rest.replace(/^[\])>\s]+/, '').replace(/^[-–|:\s]+/, '')
  return { startMs: from.ms, endMs: to ? to.ms : null, text }
}

/** Without marks such as <i> and {\an8}. */
const plain = (text: string) => text.replace(/<[^>]*>|\{[^}]*\}/g, '')
  .replaceAll('&nbsp;', ' ').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim()

export interface TimedLine { startMs: number; endMs: number; text: string }

/** The lines of a subtitle file in order; empty when there is no time in it. */
export function readSubtitles(file: string): TimedLine[] {
  const lines = file.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  const arrows = lines.some((line) => line.includes('-->'))
  const cues: Cue[] = []
  // In SRT and VTT an empty line closes a cue.
  let open = false
  const add = (line: string) => {
    const cue = cues[cues.length - 1]
    cue.text = `${cue.text} ${plain(line)}`.trim()
  }
  lines.forEach((line, i) => {
    if (arrows && !line.includes('-->')) {
      if (!line.trim()) open = false
      else if (open && !(/^\s*\d+\s*$/.test(line) && lines[i + 1]?.includes('-->'))) add(line)
      return
    }
    const cue = cueOf(line)
    // What stands behind the times of a VTT cue says where it is put, not what is said.
    if (cue) {
      cues.push({ ...cue, text: arrows ? '' : plain(cue.text) })
      open = true
    } else if (open && line.trim()) add(line)
  })
  const sorted = cues.toSorted((a, b) => a.startMs - b.startMs)
  return sorted.flatMap(({ startMs, endMs, text }, i) => {
    if (!text) return []
    const next = sorted.slice(i + 1).find((cue) => cue.startMs > startMs)?.startMs ?? startMs + OPEN_LAST_MS
    return [{ startMs, endMs: endMs !== null && endMs > startMs ? endMs : Math.min(next, startMs + OPEN_MOST_MS), text }]
  })
}

/** The lines as subtitles, in place of the ones there were. What lies past the longest video is left out. */
export function placeSubtitles(doc: VideoDoc, lines: readonly TimedLine[]): VideoDoc {
  const words = lines.filter((line) => line.startMs < VIDEO_MAX_MS).flatMap((line): CaptionWord[] => {
    const endMs = Math.min(line.endMs, VIDEO_MAX_MS)
    // Writing without spaces is one long word; it is kept in pieces that may be saved.
    return evenWords(line.text.replace(/\S{30}(?=\S)/gu, '$& '), endMs - line.startMs).map((word, i, all) => ({
      text: word.text, startMs: word.startMs + line.startMs, endMs: word.endMs + line.startMs,
      ...(i === all.length - 1 && { end: true as const }),
    }))
  })
  return { ...doc, captions: { ...doc.captions, on: true, words: words.slice(0, DOC_LIMITS.words) } }
}

const two = (value: number) => String(value).padStart(2, '0')
const time = (ms: number, point: ',' | '.') => {
  const at = Math.max(0, Math.round(ms))
  return `${two(Math.floor(at / 3_600_000))}:${two(Math.floor(at / 60_000) % 60)}:${two(Math.floor(at / 1000) % 60)}${point}${String(at % 1000).padStart(3, '0')}`
}

/** The subtitles as a file, one cue for each page on screen. */
export function writeSubtitles(doc: VideoDoc, kind: 'srt' | 'vtt'): string {
  const cues = captionLines(doc).map(({ startMs, endMs, words }, i) => {
    const text = words.map((word) => word.text).join(' ')
    return kind === 'srt'
      ? [i + 1, `${time(startMs, ',')} --> ${time(endMs, ',')}`, text]
      : [`${time(startMs, '.')} --> ${time(endMs, '.')}`, text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')]
  })
  const blocks = cues.map((cue) => cue.join('\r\n'))
  return `${(kind === 'vtt' ? ['WEBVTT', ...blocks] : blocks).join('\r\n\r\n')}\r\n`
}

const FILLERS = new Set('anu er erm euh eh ehm em ah uh um uhm hm mm mh äh ähm öh えー えっと あの 음 어 嗯 呃'.split(' '))
/** What a drawn-out one comes down to: eeee, ummm, hmmmm, aaah. */
const DRAWN_OUT = new Set('e em eh ehm um uh uhm hm ah m er erm'.split(' '))

export function isFiller(written: string): boolean {
  const word = written.toLowerCase().replace(/[^\p{L}]+/gu, '')
  if (FILLERS.has(word)) return true
  const short = word.replace(/(.)\1+/gu, '$1')
  return short.length < word.length && DRAWN_OUT.has(short)
}

export const fillerWords = (doc: VideoDoc): CaptionWord[] => doc.captions.words.filter((word) => isFiller(word.text) && word.endMs - word.startMs > 50)

/** The filler words taken out with the time they take, from every track; null when that makes too many parts to save. */
export function withoutFillers(doc: VideoDoc, newId: () => string): VideoDoc | null {
  const ranges: Range[] = fillerWords(doc).map(({ startMs, endMs }) => ({ fromMs: startMs, toMs: endMs }))
  // A line that ended on a filler word ends on the word before it.
  const words = doc.captions.words.map((word, i, all) => (all[i + 1]?.end && isFiller(all[i + 1].text) ? { ...word, end: true as const } : word))
  const cut = cutOut({ ...doc, captions: { ...doc.captions, words } }, ranges, newId)
  return (['clips', 'audio', 'overlays', 'texts'] as const).some((track) => cut[track].length > DOC_LIMITS[track]) ? null : cut
}
