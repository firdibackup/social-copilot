'use client'

import { useEffect, useRef, useState } from 'react'
import { errorCode, followJob, followMedia, videoApi } from '@/lib/video/client'
import { evenWords, insertAudio, insertVoice, replaceVoice, type SpokenPart } from '@/lib/video/compose'
import type { VideoDoc } from '@/lib/video/doc'
import { clipSpans } from '@/lib/video/engine'
import { isVoice, VOICES, type VideoErrorCode, type VideoMedia, type VoiceName } from '@/lib/video/options'
import type { Playhead } from './use-player'
import type { Edit } from './use-project'

export interface Reader { voice: VoiceName; ratePct: number }
/** `voice.name` of a sentence the owner read aloud; it isn't one of VOICES, so no reader is ever named for it. */
export const RECORDED = 'rekaman'

/**
 * The sentences of the video and the voice that reads them. A sentence goes by the id of its voice (an audio item), or by
 * the id of its clip while the scene still waits for one (`Clip.line`).
 */
export interface Voices {
  reader: Reader
  /** Only marks the sentences; `remake` has them spoken. */
  setReader: (reader: Reader) => void
  /** As the owner last wrote it, also while the voice still says the old one. */
  textOf: (id: string) => string
  write: (id: string, text: string) => void
  /** Every sentence, in the order of the video. */
  ids: readonly string[]
  /** Those whose voice is missing, or doesn't match the sentence, the reader or the speed. */
  stale: readonly string[]
  /** Being spoken now, or waiting for it. */
  busy: readonly string[]
  /** How many sentences the run that is busy started with. */
  total: number
  /** The sentences that were left when one could not be spoken. */
  failed: { ids: readonly string[]; error: VideoErrorCode } | null
  /** Has them spoken one after another; all of them are one undo step. */
  remake: (ids: readonly string[]) => Promise<void>
  /** A new sentence at the playhead. False when it could not be spoken (`failed` says why). */
  add: (text: string) => Promise<boolean>
  /** Any text spoken, to be heard first. The last ones are kept, so hearing and placing it makes the voice once. */
  tryOut: (text: string, reader: Reader) => Promise<Tried | null>
  /** Puts it on the timeline as an item of its own, with its words in the subtitles when they are wanted. */
  putTried: (tried: Tried, atMs: number, subtitles: boolean) => void
  /** The sentence that is heard, or waits, at a moment. */
  at: (ms: number) => { id: string; text: string } | null
  /** Puts the owner's own voice in place of that sentence's, or at a moment. */
  putOwn: (file: VideoMedia, to: { id: string } | { atMs: number }) => void
}

export interface Tried { key: string; text: string; reader: Reader; spoken: SpokenPart; file: VideoMedia }
export const triedKey = (text: string, { voice, ratePct }: Reader) => [voice, ratePct, text.trim()].join('|')

async function speak(text: string, { voice, ratePct }: Reader): Promise<{ spoken: SpokenPart; file: VideoMedia }> {
  const { jobId } = await videoApi<{ jobId: string }>('voice', { method: 'POST', body: { text, voice, ratePct } })
  const spoken = (await followJob(jobId)).result as SpokenPart
  return { spoken, file: await followMedia(spoken.assetId) }
}

export function useVoices({ doc, latest, edit, files, addFiles, playhead }: {
  doc: VideoDoc; latest: () => VideoDoc; edit: Edit; files: Readonly<Record<string, VideoMedia>>; addFiles: (files: VideoMedia[]) => void; playhead: Playhead
}): Voices {
  const [chosen, setReader] = useState<Reader | null>(null)
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({})
  const [busy, setBusy] = useState<readonly string[]>([])
  const [total, setTotal] = useState(0)
  const [failed, setFailed] = useState<Voices['failed']>(null)
  const now = useRef({ drafts, files })
  const runs = useRef(0)
  const tried = useRef<readonly Tried[]>([])
  useEffect(() => { now.current = { drafts, files } })

  const first = doc.audio.find((item) => isVoice(item.voice?.name))?.voice
  const reader: Reader = chosen ?? { voice: first && isVoice(first.name) ? first.name : VOICES[1].name, ratePct: first ? Math.min(50, first.ratePct) : 0 }
  const lines = [
    ...doc.audio.flatMap((item) => item.role === 'voice' && item.voice ? [{ id: item.id, startMs: item.startMs, endMs: item.startMs + item.durationMs, text: item.voice.text, voice: item.voice }] : []),
    ...clipSpans(doc).flatMap(({ clip, startMs, endMs }) => clip.line ? [{ id: clip.id, startMs, endMs, text: clip.line, voice: null }] : []),
  ].toSorted((a, b) => a.startMs - b.startMs)
  const textOf = (id: string) => drafts[id] ?? lines.find((line) => line.id === id)?.text ?? ''
  const stale = lines.filter(({ id, text, voice }) => !voice || textOf(id).trim() !== text
    || (chosen !== null && isVoice(voice.name) && (voice.name !== chosen.voice || voice.ratePct !== chosen.ratePct))).map((line) => line.id)

  const lengths = () => Object.fromEntries(Object.values(now.current.files).map((file) => [file.id, file.durationMs]))
  /** The voice in place of the sentence's old one, or for the scene that waited. Gone meanwhile: nothing happens. */
  const place = (before: VideoDoc, id: string, spoken: SpokenPart, voice: { name: string; text: string; ratePct: number; say?: string }): VideoDoc => {
    if (before.audio.some((item) => item.id === id)) return replaceVoice(before, id, spoken, voice, lengths())
    return before.clips.some((clip) => clip.id === id && clip.line) ? insertVoice(before, spoken, { ...voice, clipId: id }, 0, lengths()).doc : before
  }
  const forget = (id: string, text: string) => setDrafts((before) => before[id]?.trim() === text ? Object.fromEntries(Object.entries(before).filter(([key]) => key !== id)) : before)

  const remake = async (ids: readonly string[]) => {
    if (busy.length || !ids.length) return
    const tag = `voices:${++runs.current}`
    setFailed(null)
    setBusy(ids)
    setTotal(ids.length)
    for (const [index, id] of ids.entries()) {
      const { audio, clips } = latest()
      const old = audio.find((item) => item.id === id)?.voice
      const text = (now.current.drafts[id] ?? old?.text ?? clips.find((clip) => clip.id === id)?.line ?? '').trim()
      if (text) {
        // The sentence's own reading ("lima ribu" for "5.000") holds while its words stay the same, see spoken.ts.
        const say = old?.say && text === old.text ? old.say : undefined
        try {
          const { spoken, file } = await speak(say ?? text, reader)
          addFiles([file])
          edit((before) => place(before, id, spoken, { name: reader.voice, text, ratePct: reader.ratePct, ...(say && { say }) }), tag)
          forget(id, text)
        } catch (cause) {
          setFailed({ ids: ids.slice(index), error: errorCode(cause) })
          break
        }
      }
      setBusy(ids.slice(index + 1))
    }
    setBusy([])
  }

  return {
    reader, setReader, textOf, ids: lines.map((line) => line.id), stale, busy, total, failed, remake,
    write: (id, text) => {
      if (doc.clips.some((clip) => clip.id === id)) edit((before) => ({ ...before, clips: before.clips.map((clip) => clip.id === id ? { ...clip, line: text || undefined } : clip) }), `line:${id}`)
      else setDrafts((before) => ({ ...before, [id]: text }))
    },
    add: async (text) => {
      const atMs = Math.round(playhead.get())
      setFailed(null)
      try {
        const { spoken, file } = await speak(text.trim(), reader)
        addFiles([file])
        edit((before) => {
          const under = clipSpans(before).find((span) => atMs >= span.startMs && atMs < span.endMs)
          return insertVoice(before, spoken, { name: reader.voice, text: text.trim(), ratePct: reader.ratePct, clipId: under?.clip.id ?? null }, atMs).doc
        })
        return true
      } catch (cause) {
        setFailed({ ids: [], error: errorCode(cause) })
        return false
      }
    },
    tryOut: async (words, as) => {
      const text = words.trim()
      const key = triedKey(text, as)
      const known = tried.current.find((one) => one.key === key)
      if (known) return known
      setFailed(null)
      try {
        const made = { key, text, reader: as, ...await speak(text, as) }
        tried.current = [made, ...tried.current].slice(0, 10)
        return made
      } catch (cause) {
        setFailed({ ids: [], error: errorCode(cause) })
        return null
      }
    },
    putTried: ({ text, reader: { voice, ratePct }, spoken, file }, atMs, subtitles) => {
      addFiles([file])
      edit((before) => insertVoice(before, subtitles ? spoken : { ...spoken, words: [] }, { name: voice, text, ratePct, clipId: null }, atMs).doc)
    },
    at: (ms) => {
      const line = lines.find((one) => ms >= one.startMs && ms < one.endMs)
      return line ? { id: line.id, text: textOf(line.id) } : null
    },
    putOwn: (file, to) => {
      addFiles([file])
      if ('atMs' in to) return edit((before) => insertAudio(before, 'voice', { assetId: file.id, durationMs: file.durationMs }, to.atMs).doc)
      const text = textOf(to.id).trim()
      edit((before) => place(before, to.id, { assetId: file.id, durationMs: file.durationMs, words: evenWords(text, file.durationMs) }, { name: RECORDED, text, ratePct: 0 }))
      forget(to.id, text)
    },
  }
}
