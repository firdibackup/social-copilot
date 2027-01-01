'use client'

import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useState, useTransition, type ReactNode, type RefObject } from 'react'
import { Notice } from '@/components/notice'
import type { PostTikTok } from '@/lib/post-tiktok'
import { TIKTOK_DESCRIPTION_MAX, TIKTOK_TITLE_MAX, TIKTOK_VIDEO_CAPTION_MAX, isTikTokPrivacy, tiktokOptionsError, type TikTokCreator, type TikTokOptions, type TikTokPrivacy } from '@/lib/tiktok-options'
import { loadTikTokCreatorAction } from './tiktok-actions'

const LINK = 'font-medium text-ink underline underline-offset-2'
const SECONDARY =
  'min-h-11 rounded-lg border border-hairline bg-white px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-zinc-50 disabled:opacity-60'
const PRIMARY =
  'min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:opacity-60'
const MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en'
const BRANDED_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en'

interface TikTokDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>
  /** Counts the times it was opened: every opening starts a fresh form and asks TikTok about the account again. */
  opened: number
  /** What is being sent: TikTok doesn't take everything, which the form says before it asks anything. */
  content: { postId: string } | { projectId: string }
  link: 'active' | 'needs_reconnect' | 'none'
  current: PostTikTok | null
  /** The post is already out on Instagram or Threads, so TikTok goes now instead of with the schedule. */
  isOut: boolean
  photos: { id: string; url: string }[]
  /** A Reels post: TikTok gets the video, so there is no title of its own, and Duet and Stitch are asked about. */
  video?: { url: string | null; seconds: number | null } | null
  caption: string
  /** Each returns a message, or null once done. The video editor holds the choices itself until it has a post. */
  onSave: (options: TikTokOptions) => Promise<string | null>
  onRemove: () => Promise<string | null>
}

/** Posting ke TikTok: the choices TikTok asks its creators to make themselves for every post. */
export function TikTokDialog({ dialogRef, opened, ...form }: TikTokDialogProps) {
  const t = useTranslations('editor.tiktokDialog')
  const close = () => dialogRef.current?.close()

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="tiktok-dialog-heading"
      className="m-auto w-[min(30rem,calc(100%-2rem))] rounded-2xl border border-hairline bg-white p-0 text-ink backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]"
    >
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="tiktok-dialog-heading" className="text-lg font-semibold text-ink">
            {t('title')}
          </h2>
          <button
            type="button"
            aria-label={t('close')}
            onClick={close}
            className="-mr-2 -mt-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {opened > 0 && <TikTokBody key={opened} {...form} close={close} />}
      </div>
    </dialog>
  )
}

type BodyProps = Omit<TikTokDialogProps, 'dialogRef' | 'opened'> & { close: () => void }

function TikTokBody(props: BodyProps) {
  const t = useTranslations('editor.tiktokDialog')
  const { link, current } = props

  if (current?.status === 'publishing') return <p className="text-sm text-ink-muted">{t('publishing')}</p>
  if (current?.status === 'published') {
    return (
      <p className="text-sm text-ink-muted">
        {t('published')}{' '}
        {current.permalink && (
          <a href={current.permalink} target="_blank" rel="noreferrer" className={LINK}>
            {t('view')}
          </a>
        )}
      </p>
    )
  }
  if (link !== 'active') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">{t(link === 'none' ? 'notConnected' : 'expired')}</p>
        <a href="/api/auth/tiktok/start" className={`inline-flex items-center ${PRIMARY}`}>
          {t(link === 'none' ? 'connect' : 'reconnect')}
        </a>
      </div>
    )
  }
  return <CreatorForm {...props} />
}

/** Reads the account first: who posts, who may see it and whether comments are possible come from TikTok. */
function CreatorForm(props: BodyProps) {
  const t = useTranslations('editor.tiktokDialog')
  const { content, current, onRemove, close } = props
  const [source] = useState(content)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Awaited<ReturnType<typeof loadTikTokCreatorAction>> | null>(null)
  const [removing, startRemoving] = useTransition()

  useEffect(() => {
    let isCurrent = true
    void loadTikTokCreatorAction(source)
      .catch(() => ({ error: t('offline') }))
      .then((next) => {
        if (isCurrent) setResult(next)
      })
    return () => {
      isCurrent = false
    }
  }, [attempt, source, t])

  if (!result) {
    return (
      <p role="status" className="py-6 text-center text-sm text-ink-muted">
        {t('loading')}
      </p>
    )
  }
  if ('error' in result) {
    return (
      <div className="space-y-4">
        <Notice tone="error">{result.error}</Notice>
        <div className="flex flex-wrap justify-end gap-2">
          {current?.enabled && (
            <button
              type="button"
              disabled={removing}
              onClick={() =>
                startRemoving(async () => {
                  const failure = await onRemove().catch(() => t('offline'))
                  if (failure) setResult({ error: failure })
                  else close()
                })
              }
              className={`${SECONDARY} sm:mr-auto`}
            >
              {t('remove')}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setResult(null)
              setAttempt((count) => count + 1)
            }}
            className={SECONDARY}
          >
            {t('retry')}
          </button>
        </div>
      </div>
    )
  }
  return <OptionsForm {...props} creator={result.creator} />
}

function OptionsForm({ current, isOut, photos, video, caption, onSave, onRemove, creator, close }: BodyProps & { creator: TikTokCreator }) {
  const t = useTranslations('editor.tiktokDialog')
  const id = useId()
  const saved = current?.options
  const [title, setTitle] = useState(video ? '' : (saved?.title ?? ''))
  const [text, setText] = useState(saved?.caption ?? caption)
  // TikTok wants the audience picked by hand: nothing is chosen until the owner does.
  const [privacy, setPrivacy] = useState<TikTokPrivacy | ''>(
    saved && creator.privacyOptions.includes(saved.privacy) ? saved.privacy : '',
  )
  const [allowComment, setAllowComment] = useState(Boolean(saved?.allowComment) && !creator.commentDisabled)
  const [allowDuet, setAllowDuet] = useState(Boolean(saved?.allowDuet) && !creator.duetDisabled)
  const [allowStitch, setAllowStitch] = useState(Boolean(saved?.allowStitch) && !creator.stitchDisabled)
  const [isCommercial, setIsCommercial] = useState(Boolean(saved?.brandOrganic || saved?.brandContent))
  const [brandOrganic, setBrandOrganic] = useState(saved?.brandOrganic ?? false)
  const [brandContent, setBrandContent] = useState(saved?.brandContent ?? false)
  const [isAigc, setIsAigc] = useState(saved?.isAigc ?? true)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const textMax = video ? TIKTOK_VIDEO_CAPTION_MAX : TIKTOK_DESCRIPTION_MAX
  const options = {
    title,
    // Left as it is, it keeps following the post's caption.
    caption: text.trim() === caption.trim() ? null : text.trim(),
    privacy,
    allowComment,
    allowDuet: Boolean(video) && allowDuet,
    allowStitch: Boolean(video) && allowStitch,
    brandOrganic: isCommercial && brandOrganic,
    brandContent: isCommercial && brandContent,
    isAigc,
  }
  const isUndisclosed = isCommercial && !brandOrganic && !brandContent
  const isTooLong = Boolean(video?.seconds && creator.maxVideoSeconds && video.seconds > creator.maxVideoSeconds)
  const canSave = !isUndisclosed && !isTooLong && (video || photos.length > 0) && tiktokOptionsError(options, creator) === null

  function run(action: () => Promise<string | null>) {
    startTransition(async () => {
      const failure = await action().catch(() => t('offline'))
      if (failure) setError(failure)
      else close()
    })
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        // Shown over another form's dialog too, which must not take this press as its own.
        event.stopPropagation()
        if (canSave) run(() => onSave(options as TikTokOptions))
      }}
      className="space-y-5"
    >
      {current?.status === 'failed' && current.lastError && <Notice tone="error">{current.lastError}</Notice>}

      <div className="space-y-2">
        <p className="break-words text-sm text-ink-muted">
          {t.rich('postingAs', {
            name: creator.nickname || creator.username,
            strong: (chunks) => <span className="font-medium text-ink">{chunks}</span>,
          })}
        </p>
        {video?.url ? (
          <video src={video.url} poster={photos[0]?.url} controls playsInline preload="none" aria-label={t('previewVideo')} className="mx-auto max-h-72 rounded-lg border border-hairline bg-black" />
        ) : photos.length > 0 ? (
          <ul tabIndex={0} aria-label={t('preview')} className="flex gap-2 overflow-x-auto pb-1">
            {photos.map((photo, index) => (
              <li key={photo.id} className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage URL, as in the rest of the editor */}
                <img
                  src={photo.url}
                  alt={t('slide', { number: index + 1 })}
                  width={144}
                  height={180}
                  className="h-45 w-36 rounded-lg border border-hairline object-cover"
                />
              </li>
            ))}
          </ul>
        ) : (
          <Notice tone="warning">{t('noPhotos')}</Notice>
        )}
        {isTooLong && <Notice tone="error">{t('tooLong', { seconds: creator.maxVideoSeconds! })}</Notice>}
      </div>

      {!video && (
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${id}-title`} className="text-sm font-medium text-ink">
              {t('titleLabel')}
            </label>
            <span className="text-xs text-ink-muted">
              {title.length}/{TIKTOK_TITLE_MAX}
            </span>
          </div>
          <input
            id={`${id}-title`}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TIKTOK_TITLE_MAX}
            aria-describedby={`${id}-title-hint`}
            className="min-h-11 w-full rounded-lg border border-hairline bg-white px-3 text-sm text-ink"
          />
          <p id={`${id}-title-hint`} className="text-xs text-ink-muted">
            {t('titleHint')}
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={`${id}-caption`} className="text-sm font-medium text-ink">
            {t(video ? 'videoCaptionLabel' : 'captionLabel')}
          </label>
          <span className="text-xs text-ink-muted">
            {text.length}/{textMax}
          </span>
        </div>
        <textarea
          id={`${id}-caption`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={textMax}
          rows={4}
          aria-describedby={`${id}-caption-hint`}
          className="w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-ink"
        />
        <p id={`${id}-caption-hint`} className="text-xs text-ink-muted">
          {t('captionHint')}
        </p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-privacy`} className="text-sm font-medium text-ink">
          {t('privacyLabel')}
        </label>
        <select
          id={`${id}-privacy`}
          required
          value={privacy}
          onChange={(event) => setPrivacy(isTikTokPrivacy(event.target.value) ? event.target.value : '')}
          className="min-h-11 w-full rounded-lg border border-hairline bg-white px-3 text-sm text-ink"
        >
          <option value="" disabled>
            {t('privacyPlaceholder')}
          </option>
          {creator.privacyOptions.map((level) => (
            <option key={level} value={level} disabled={level === 'SELF_ONLY' && options.brandContent} title={level === 'SELF_ONLY' && options.brandContent ? t('brandedNotPrivate') : undefined}>
              {t(`privacy.${level}`)}
            </option>
          ))}
        </select>
        {options.brandContent && <p className="text-xs text-ink-muted">{t('brandedNotPrivate')}</p>}
      </div>

      <div className="space-y-1">
        <Check
          checked={allowComment}
          onChange={setAllowComment}
          disabled={creator.commentDisabled}
          label={t('comments')}
          hint={creator.commentDisabled ? t('commentsOff') : null}
        />
        {video && (
          <>
            <Check checked={allowDuet} onChange={setAllowDuet} disabled={creator.duetDisabled} label={t('duet')} hint={creator.duetDisabled ? t('duetOff') : null} />
            <Check checked={allowStitch} onChange={setAllowStitch} disabled={creator.stitchDisabled} label={t('stitch')} hint={creator.stitchDisabled ? t('stitchOff') : null} />
          </>
        )}
        <Check checked={isAigc} onChange={setIsAigc} label={t('aigc')} hint={t('aigcHint')} />
        <Check checked={isCommercial} onChange={setIsCommercial} label={t('commercial')} hint={t('commercialHint')} />
        {isCommercial && (
          <div className="space-y-1 pl-6">
            <Check checked={brandOrganic} onChange={setBrandOrganic} label={t('yourBrand')} hint={t('yourBrandHint')} />
            <Check
              checked={brandContent}
              onChange={setBrandContent}
              disabled={privacy === 'SELF_ONLY' && !brandContent}
              label={t('brandedContent')}
              hint={privacy === 'SELF_ONLY' ? t('brandedNotPrivate') : t('brandedContentHint')}
            />
            <p id={`${id}-disclosure`} role="status" className="pt-1 text-sm text-ink">
              {t(isUndisclosed ? 'pickOne' : brandContent ? 'labelPaid' : 'labelPromo', { kind: video ? 'video' : 'photo' })}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-2 text-sm text-ink-muted">
        <p>
          {t.rich(options.brandContent ? 'declarationBranded' : 'declaration', {
            music: (chunks) => <LegalLink href={MUSIC_URL}>{chunks}</LegalLink>,
            branded: (chunks) => <LegalLink href={BRANDED_URL}>{chunks}</LegalLink>,
          })}
        </p>
        <p>{t(isOut ? 'nowNote' : 'scheduleNote')}</p>
        {video && <p>{t('processing')}</p>}
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        {current?.enabled && (
          <button type="button" disabled={pending} onClick={() => run(onRemove)} className={`${SECONDARY} sm:mr-auto`}>
            {t('remove')}
          </button>
        )}
        <button type="button" onClick={close} className={SECONDARY}>
          {t('cancel')}
        </button>
        {/* A disabled button shows no tooltip of its own in every browser. */}
        <span title={isUndisclosed ? t('pickOne') : undefined}>
          <button
            type="submit"
            disabled={pending || !canSave}
            aria-describedby={isUndisclosed ? `${id}-disclosure` : undefined}
            className={PRIMARY}
          >
            {pending ? t('saving') : t(isOut ? 'postNow' : 'save')}
          </button>
        </span>
      </div>
    </form>
  )
}

function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
    </a>
  )
}

interface CheckProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  hint: string | null
  disabled?: boolean
}

function Check({ checked, onChange, label, hint, disabled = false }: CheckProps) {
  return (
    <label className={`flex min-h-11 items-start gap-2.5 py-1.5 text-sm ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
        className="mt-0.5 size-4 shrink-0 accent-accent disabled:opacity-50"
      />
      <span>
        <span className="block font-medium text-ink">{label}</span>
        {hint && <span className="block text-xs text-ink-muted">{hint}</span>}
      </span>
    </label>
  )
}
