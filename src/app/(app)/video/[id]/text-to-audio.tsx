'use client'

import { LoaderCircle, Pause, Play, Plus, Sparkles, Type } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { VOICE_TEXT_MAX, VOICES } from '@/lib/video/options'
import { cx, FIELD, PRIMARY, SECONDARY, Select, Slider, Switch } from './controls'
import { useEditor } from './editor-context'
import { triedKey, type Reader, type Tried } from './use-voices'

/** Any text, typed or taken from the video, spoken by a voice of its own: heard first, then put on the timeline. */
export function TextToAudio() {
  const t = useTranslations('video.audioPanel')
  const id = useId()
  const { doc, panel, pause, playhead, playing, say, selectedId, voices } = useEditor()
  const [text, setText] = useState('')
  const [as, setAs] = useState<Reader>({ voice: voices.reader.voice, ratePct: 0 })
  const [subtitles, setSubtitles] = useState(true)
  /** The text on the picture these words come from: the voice starts with it. */
  const [from, setFrom] = useState<string | null>(null)
  const [making, setMaking] = useState<'hear' | 'put' | null>(null)
  const [heard, setHeard] = useState<string | null>(null)
  const sound = useRef<HTMLAudioElement>(null)
  useEffect(() => { if (playing || panel !== 'voice') sound.current?.pause() }, [playing, panel])

  const chosen = doc.texts.find((item) => item.id === selectedId)
  const empty = !text.trim()
  const on = heard !== null && heard === triedKey(text, as)
  const make = async (why: 'hear' | 'put', then: (tried: Tried) => void) => {
    setMaking(why)
    const tried = await voices.tryOut(text, as)
    setMaking(null)
    if (tried) then(tried)
  }
  const hear = () => {
    const player = sound.current!
    if (on) return player.pause()
    void make('hear', ({ key, file }) => {
      if (!file.url) return
      pause()
      player.src = file.url
      void player.play().then(() => setHeard(key), () => setHeard(null))
    })
  }
  const put = () => void make('put', (tried) => {
    sound.current?.pause()
    const at = doc.texts.find((item) => item.id === from)?.startMs
    voices.putTried(tried, at ?? Math.round(playhead.get()), subtitles)
    say(t(at === undefined ? 'uploaded' : 'speakPlaced'))
    setText('')
    setFrom(null)
  })
  const take = () => {
    setText(chosen!.text.slice(0, VOICE_TEXT_MAX))
    setFrom(chosen!.id)
    // Its words are on the picture already.
    setSubtitles(false)
  }
  return (
    <section className="space-y-3 rounded-xl border border-accent/30 bg-accent-soft/45 p-3">
      <audio ref={sound} hidden onPause={() => setHeard(null)} onEnded={() => setHeard(null)} />
      <label htmlFor={id} className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Sparkles size={16} className="text-accent-deep" aria-hidden="true" />{t('speak')}</label>
      <textarea id={id} rows={3} maxLength={VOICE_TEXT_MAX} disabled={making !== null} value={text} placeholder={t('speakHint')} onChange={(event) => { setText(event.target.value); if (!event.target.value) setFrom(null) }} className={cx(FIELD, 'py-2')} />
      {chosen && chosen.id !== from && <button type="button" disabled={making !== null} onClick={take} className={cx(SECONDARY, 'h-9 w-full')}><Type size={15} aria-hidden="true" />{t('speakChosen')}</button>}
      <Select label={t('speakAs')} value={as.voice} options={VOICES.toReversed().map(({ name, label }) => [name, `${label} · ${t(`sound.${name}`)}`] as const)} onChange={(voice) => setAs({ ...as, voice })} />
      <Slider label={t('rate')} min={-50} max={50} step={5} value={as.ratePct} show={as.ratePct ? `${as.ratePct > 0 ? '+' : '−'}${Math.abs(as.ratePct)}%` : t('rateNormal')} onChange={(ratePct) => setAs({ ...as, ratePct })} />
      <Switch label={t('speakSubtitles')} on={subtitles} onChange={setSubtitles} />
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <button type="button" disabled={empty || making !== null} onClick={hear} className={cx(SECONDARY, 'px-3 whitespace-nowrap')}>
          {making === 'hear' ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : on ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{t(on ? 'speakStop' : 'speakHear')}
        </button>
        <button type="button" disabled={empty || making !== null} onClick={put} className={cx(PRIMARY, 'px-2 whitespace-nowrap')}>
          {making === 'put' ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}{t('speakPut')}
        </button>
      </div>
      <p aria-live="polite" className="text-xs text-ink-muted">{making ? t('making') : t(from ? 'speakWithText' : 'ownHint')}</p>
    </section>
  )
}
