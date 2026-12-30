'use client'

import { CircleAlert, CircleCheck, Download, Trash2, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { BOOST_TEMPLATE } from '@/lib/template-pick'
import { errorCode, videoApi } from '@/lib/video/client'
import { headlines, openingPicture } from '@/lib/video/cover'
import { drawCover, jpegOf } from '@/lib/video/cover-browser'
import { cleanCoverWords, COVER_CROPS, COVER_SETS, COVER_SIZE, COVER_WORDS_MAX, NUMBER_SETS, PLAIN_SETS, type CoverLook, type CoverWords } from '@/lib/video/cover-design'
import { assetIdOf, type VideoDoc } from '@/lib/video/doc'
import { everyTracks } from '@/lib/video/nested'
import type { CoverChoice, VideoCover, VideoErrorCode, VideoMedia } from '@/lib/video/options'
import { ALERT, Chips, clock, cx, FIELD, FOCUS, Group, PRIMARY, SECONDARY, Slider, Switch } from './controls'
import { useEditor } from './editor-context'
import { useCoverOwner } from './instagram'
import { PictureGrid } from './picture-grid'
import { UploadButton, UploadRows } from './uploads'
import type { Place } from './use-library'
import { useStill } from './use-still'

const QUOTE = 'kutipan-tokoh'
type From = 'video' | Place

/** Drawn a moment after the last change, from what `look` says then. The last drawing stays until the next is there. */
function useDrawn(look: CoverLook | null, url: string, scale: number) {
  const [drawn, setDrawn] = useState<HTMLCanvasElement | null>(null)
  const [failed, setFailed] = useState('')
  const key = look ? JSON.stringify({ look, url }) : ''
  useEffect(() => {
    if (!key) return
    let current = true
    const asked = JSON.parse(key) as { look: CoverLook; url: string }
    const timer = setTimeout(() => {
      drawCover(asked.look, asked.url, scale).then((canvas) => { if (current) setDrawn(canvas) }, () => { if (current) setFailed(key) })
    }, 250)
    return () => { current = false; clearTimeout(timer) }
  }, [key, scale])
  return { drawn, failed: failed !== '' && failed === key }
}

/** The middle of a drawn cover, `height` of its 1920 tall: how Instagram crops it. */
function Crop({ from, height, className }: { from: HTMLCanvasElement | null; height: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const to = ref.current
    if (!to || !from) return
    const part = Math.round(from.height * height / COVER_SIZE.height)
    to.width = from.width
    to.height = part
    to.getContext('2d')?.drawImage(from, 0, (part - from.height) / 2)
  }, [from, height])
  return <canvas ref={ref} aria-hidden="true" className={cx('block w-full rounded-md bg-zinc-200', !from && 'animate-pulse motion-reduce:animate-none', className)} style={{ aspectRatio: `${COVER_SIZE.width} / ${height}` }} />
}

function Template({ look, url, name, on, pick }: { look: CoverLook | null; url: string; name: string; on: boolean; pick: () => void }) {
  const { drawn } = useDrawn(look, url, 0.2)
  return (
    <button type="button" aria-pressed={on} onClick={pick} className={cx('block w-full rounded-lg p-1 text-left', FOCUS, on ? 'bg-accent-soft ring-2 ring-accent' : 'hover:bg-zinc-100')}>
      <Crop from={drawn} height={COVER_CROPS['3:4']} />
      <span className={cx('mt-1 block truncate text-[11px] font-medium', on ? 'text-accent-deep' : 'text-ink')}>{name}</span>
    </button>
  )
}

/** What a cover starts from: the first title and the first picture of the video. */
function firstChoice(doc: VideoDoc, title: string, brand: boolean): CoverChoice {
  const opening = openingPicture(doc)
  const [headline] = headlines(doc).filter((item) => !item.card).sort((a, b) => a.startMs - b.startMs)
  return { slug: BOOST_TEMPLATE, words: cleanCoverWords({ title: headline?.text ?? title, support: opening?.mark }), picture: opening?.picture ?? null, brand }
}

/** What two choices have in common decides whether there is anything to save. */
const same = (a: CoverChoice, b: CoverChoice) => {
  const key = ({ slug, words, picture, brand }: CoverChoice) => JSON.stringify([slug, Object.entries(cleanCoverWords(words)), picture && [picture.assetId, picture.atMs, picture.focus.x, picture.focus.y], brand])
  return key(a) === key(b)
}

/** Nothing is loaded or drawn before the tool was opened once; after that it stays as it was left. */
export function CoverPanel() {
  const { coverOpen } = useEditor()
  const [opened, setOpened] = useState(coverOpen)
  if (coverOpen && !opened) setOpened(true)
  return opened && <Cover />
}

function Cover() {
  const { project, locale, doc, files, addFiles, library, cover, setCover, say } = useEditor()
  const owner = useCoverOwner()
  const t = useTranslations('video')
  const c = useTranslations('video.coverPanel')
  const id = useId()
  const [choice, setChoice] = useState<CoverChoice>(() => cover ?? firstChoice(doc, project.title, owner.tint !== null))
  const [from, setFrom] = useState<From>('video')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const { slug, words, picture, brand } = choice
  const change = (part: Partial<CoverChoice>) => { setError(null); setChoice((now) => ({ ...now, ...part })) }

  const file = picture ? files[picture.assetId] : undefined
  const { still, ready, failed: missing } = useStill(file, picture?.atMs ?? 0)
  const waiting = picture !== null && Boolean(file) && !still && !missing
  const lookOf = (template: string): CoverLook | null => waiting ? null : {
    slug: template, words, owner: { handle: owner.handle, brand: owner.brand }, tint: brand ? owner.tint : null,
    photo: picture && still ? { id: 'foto', width: still.width, height: still.height, focus: picture.focus } : null,
  }
  const url = still?.url ?? ''
  const look = lookOf(slug)
  const { drawn, failed } = useDrawn(look, url, 0.5)

  const { load } = library
  useEffect(() => { if (from !== 'video') load(from) }, [from, load])
  const clips = everyTracks(doc).flatMap((tracks) => tracks.clips)
  const inVideo = [...new Set(clips.flatMap(({ media }) => assetIdOf(media) ?? []))].flatMap((assetId) => files[assetId] ?? [])
  // A picture of somebody else needs its credit, and a cover has no place for one.
  const shown = from === 'video' ? inVideo : library[from]?.filter((one) => !one.credit)
  const pictures = shown?.filter((one) => one.kind !== 'audio' && one.status === 'ready')
  const put = (one: VideoMedia) => {
    addFiles([one])
    const clip = clips.find(({ media }) => assetIdOf(media) === one.id)
    const atMs = one.kind !== 'video' ? 0 : clip?.media.kind === 'video' ? Math.round(clip.media.trimStartMs + clip.durationMs * clip.media.speed / 2) : Math.round(one.durationMs / 2)
    change({ picture: { assetId: one.id, atMs, focus: clip?.focus ?? { x: 0.5, y: 0.5 } } })
  }

  const saved = cover !== null && same(cover, choice)
  const save = async () => {
    if (!look) return
    setBusy(true)
    setError(null)
    try {
      const form = new FormData()
      form.set('file', await drawCover(look, url).then(jpegOf), 'sampul.jpg')
      form.set('look', JSON.stringify({ slug, words, picture, brand }))
      const answer = await videoApi<{ cover: VideoCover }>(`projects/${project.id}/cover`, { method: 'POST', body: form })
      setCover(answer.cover)
      say(c('savedNow'))
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!(await confirmDialog({ title: c('removeTitle'), description: c('removeText'), confirmLabel: c('remove') }))) return
    setBusy(true)
    setError(null)
    try {
      await videoApi(`projects/${project.id}/cover`, { method: 'DELETE' })
      setCover(null)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setBusy(false)
    }
  }

  const word = (key: keyof CoverWords, label: string, lines = 1) => (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-xs"><label htmlFor={`${id}-${key}`} className="text-ink-muted">{label}</label><span className="text-ink-muted tabular-nums" aria-hidden="true">{Array.from(words[key]).length}/{COVER_WORDS_MAX[key]}</span></div>
      <textarea id={`${id}-${key}`} rows={lines} maxLength={COVER_WORDS_MAX[key]} value={words[key]} onChange={(event) => change({ words: { ...words, [key]: event.target.value.replace(/\n/g, ' ') } })}
        className={cx(FIELD, 'block resize-none py-2 max-lg:text-base')} />
    </div>
  )
  return (
    <div>
      <div className="px-4 pb-4">
        <div role="img" aria-label={c('preview', { title: words.title })} className="grid grid-cols-[minmax(0,1fr)_76px] items-start gap-3">
          <Crop from={drawn} height={COVER_SIZE.height} />
          <div className="space-y-2 text-center text-[11px] text-ink-muted">
            <div><Crop from={drawn} height={COVER_CROPS['3:4']} /><p className="mt-1">{c('grid')}</p></div>
            <div><Crop from={drawn} height={COVER_CROPS['1:1']} /><p className="mt-1">{c('square')}</p></div>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-muted">{c('safe')}</p>
        {(failed || missing) && <p role="alert" className={cx(ALERT, 'mt-2')}>{c(missing ? 'noPicture' : 'notDrawn')}</p>}
      </div>
      <Group title={c('templates')}>
        <ul className="grid grid-cols-3 gap-1">
          {COVER_SETS.map((set) => <li key={set.slug} className="min-w-0"><Template look={lookOf(set.slug)} url={url} name={set.name[locale]} on={set.slug === slug} pick={() => change({ slug: set.slug })} /></li>)}
        </ul>
      </Group>
      <Group title={c('words')}>
        <div className="space-y-3">
          {word('title', c(slug === QUOTE ? 'quote' : 'title'), 3)}
          {NUMBER_SETS.includes(slug) && word('number', c('number'))}
          {word('label', c(slug === QUOTE ? 'quoteName' : 'label'))}
          {word('support', c(slug === QUOTE ? 'quoteRole' : 'support'), 2)}
        </div>
      </Group>
      <Group title={c('picture')}>
        {PLAIN_SETS.includes(slug) ? <p className="text-xs text-ink-muted">{c('plain')}</p> : (
          <div className="space-y-3">
            <Chips label={t('media.place')} value={from} options={[['video', c('fromVideo')], ['mine', t('media.allVideos')], ['aset', t('media.fromAset')]]} onChange={setFrom} />
            {from !== 'video' && library.error && <p role="alert" className="text-xs text-red-800">{t(`errors.${library.error}`)}</p>}
            {!pictures && !library.error && <p role="status" className="text-xs text-ink-muted">{t('kanvas.replace.loading')}</p>}
            {pictures?.length === 0 && <p className="text-xs text-ink-muted">{t('kanvas.replace.empty')}</p>}
            {!!pictures?.length && <PictureGrid files={pictures} put={put} current={picture?.assetId ?? null} />}
            <UploadRows from="cover" />
            <UploadButton from="cover" accept="image/jpeg,image/png,image/webp,image/avif" done={put} className={cx(SECONDARY, 'h-9 w-full')}><Upload size={16} aria-hidden="true" />{t('kanvas.replace.upload')}</UploadButton>
            {picture && file && (
              <>
                {file.kind === 'video' && <Slider label={c('moment')} min={0} max={Math.max(0, file.durationMs - 100)} step={100} value={picture.atMs} show={clock(picture.atMs, true)} onChange={(atMs) => change({ picture: { ...picture, atMs } })} />}
                <Slider label={c('moveX')} min={0} max={100} value={Math.round(picture.focus.x * 100)} show={`${Math.round(picture.focus.x * 100)}%`} onChange={(x) => change({ picture: { ...picture, focus: { ...picture.focus, x: x / 100 } } })} />
                <Slider label={c('moveY')} min={0} max={100} value={Math.round(picture.focus.y * 100)} show={`${Math.round(picture.focus.y * 100)}%`} onChange={(y) => change({ picture: { ...picture, focus: { ...picture.focus, y: y / 100 } } })} />
              </>
            )}
          </div>
        )}
      </Group>
      {owner.tint && <div className="px-4 pb-4"><Switch label={c('brand')} on={brand} onChange={(on) => change({ brand: on })} /></div>}
      <div className="sticky bottom-0 space-y-2 border-t border-hairline bg-white px-4 py-3">
        {error && <p role="alert" className={cx(ALERT, 'flex gap-2')}><CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{t(`errors.${error}`)}</p>}
        <button type="button" disabled={busy || saved || !look || !ready || !drawn || failed} onClick={() => void save()} className={cx(PRIMARY, 'w-full')}>
          {saved && <CircleCheck size={16} aria-hidden="true" />}{c(busy ? 'saving' : saved ? 'saved' : cover ? 'saveAgain' : 'save')}
        </button>
        {cover && (
          <div className="grid grid-cols-2 gap-2">
            <CoverDownload cover={cover} title={project.title} className={cx(SECONDARY, 'px-2')} />
            <button type="button" disabled={busy} onClick={() => void remove()} className={cx(SECONDARY, 'px-2')}><Trash2 size={16} aria-hidden="true" />{c('remove')}</button>
          </div>
        )}
      </div>
    </div>
  )
}

export function CoverDownload({ cover, title, className }: { cover: VideoCover; title: string; className: string }) {
  const c = useTranslations('video.coverPanel')
  const name = `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'video'}.jpg`
  return <a href={`${cover.url}&download=${encodeURIComponent(name)}`} className={className}><Download size={16} aria-hidden="true" />{c('download')}</a>
}
