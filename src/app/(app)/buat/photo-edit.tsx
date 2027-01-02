import { Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { MediaImage } from '@/components/media-image'
import { EDIT_KEPT, editCodes, editGroup, ownWordsAllowed, type PhotoEdit, type PhotoEditGroup } from '@/lib/photo-edit-options'
import { PHOTO_NOTE_MAX_LENGTH } from '@/lib/slide-photos'

const BUTTON = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 md:min-h-9'
export const SECONDARY = `${BUTTON} border border-hairline bg-white font-medium text-ink hover:bg-zinc-50`

/** `sudut:atas` as its place in the texts; typed as one of them, and a test checks that every code has its texts. */
const key = (code: string) => code.replace(':', '.') as 'sudut.atas'

/** A change by the name it has on its button, without its capital; the owner's own words as they are. */
export function usePhotoEditName() {
  const t = useTranslations('editor.slidePhotos.edit')
  return (note: string) => (editGroup(note) ? t(`options.${key(note)}.tag`) : note || t('changed'))
}

interface PhotoEditPanelProps {
  /** What the photo is called. */
  name: string
  /** The change it has now; '' for none. */
  note: string
  groups: readonly PhotoEditGroup[]
  /** The group to begin in: what the picture note asks for. */
  first: PhotoEditGroup | null
  onApply: (note: string) => void
  onCancel: () => void
}

/** One change for one photo. Nothing is made yet: it happens with the carousel, at no extra quota. */
export function PhotoEditPanel({ name, note, groups, first, onApply, onCancel }: PhotoEditPanelProps) {
  const t = useTranslations('editor.slidePhotos.edit')
  const id = useId()
  const [picked, setPicked] = useState(editGroup(note) ? note : '')
  const [own, setOwn] = useState(note && !editGroup(note) ? note : '')
  const chosen = own.trim() || picked
  const panel = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest' })
    panel.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [])

  const ordered = first ? [first, ...groups.filter((group) => group !== first)] : groups
  return (
    <fieldset ref={panel} className="mt-2 scroll-my-4 rounded-xl border border-hairline bg-white p-3"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel() } }}>
      <legend className="sr-only">{t('title', { name })}</legend>
      <p aria-hidden="true" className="text-sm font-semibold break-words text-ink">{t('title', { name })}</p>
      <p className="mt-0.5 text-xs text-pretty text-ink-muted">{t('hint')}</p>
      {ordered.map((group) => (
        <div key={group} role="group" aria-labelledby={`${id}-${group}`} className="mt-3">
          <p id={`${id}-${group}`} className="text-xs font-medium text-ink">{t(`groups.${group}`)}</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {editCodes(group).map((code) => (
              <label key={code} className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-hairline bg-white px-3.5 text-sm text-ink transition-colors hover:border-zinc-400 has-checked:border-accent has-checked:bg-accent-soft has-checked:font-semibold has-checked:text-accent-deep has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent md:min-h-9">
                <input type="radio" name={id} value={code} checked={!own.trim() && picked === code} onChange={() => { setPicked(code); setOwn('') }} className="sr-only" />
                {t(`options.${key(code)}.label`)}
              </label>
            ))}
          </div>
        </div>
      ))}
      {ownWordsAllowed(groups) && (
        <label className="mt-3 block text-xs font-medium text-ink">
          {t('own')}
          <input type="text" value={own} maxLength={PHOTO_NOTE_MAX_LENGTH} onChange={(event) => setOwn(event.target.value)} placeholder={t('ownPlaceholder')}
            className="mt-1.5 block h-11 w-full rounded-xl border border-hairline bg-white px-3 text-base font-normal text-ink placeholder:text-ink-muted focus-visible:border-accent focus-visible:outline-none md:h-10 md:text-sm" />
        </label>
      )}
      {chosen && (
        <p role="status" className="mt-3 text-xs text-pretty text-ink-muted">{t(editGroup(chosen) === 'latar' ? 'cutNote' : 'warn')}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={!chosen} onClick={() => onApply(chosen)} className={`${BUTTON} bg-accent font-semibold text-white hover:bg-accent-deep`}>{t('apply')}</button>
        <button type="button" onClick={onCancel} className={SECONDARY}>{t('cancel')}</button>
      </div>
    </fieldset>
  )
}

/** In the photo's preview: what the AI will change in it, and the way there or back. */
export function PhotoEditNote({ note, onEdit, onOriginal }: { note: string | null; onEdit: () => void; onOriginal: () => void }) {
  const t = useTranslations('editor.slidePhotos.edit')
  const nameOf = usePhotoEditName()
  return (
    <div className="mt-3 border-t border-hairline pt-3">
      {note !== null && (
        <>
          <p className="text-sm font-semibold break-words text-ink">{t('pending', { change: nameOf(note) })}</p>
          <p className="mt-0.5 mb-2 text-xs text-ink-muted">{t('later')}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onEdit} className={SECONDARY}><Sparkles size={15} className="text-accent" aria-hidden="true" />{t(note === null ? 'start' : 'other')}</button>
        {note !== null && <button type="button" onClick={onOriginal} className={SECONDARY}>{t('original')}</button>}
      </div>
      {note === null && <p className="mt-2 text-xs text-pretty text-ink-muted">{t('startHint')}</p>}
    </div>
  )
}

interface PhotoEditedProps {
  edits: PhotoEdit[]
  /** The finished slide. */
  image: string
  /** How much of the month's quota the original costs; null for a free trial. */
  cost: string | null
  /** Unset while the slide can't be changed. */
  onBack?: () => void
}

/** Under a finished slide: the owner's original beside what the AI made of it, to compare. */
export function PhotoEdited({ edits, image, cost, onBack }: PhotoEditedProps) {
  const t = useTranslations('editor.slidePhotos.edit')
  const nameOf = usePhotoEditName()
  const changed = edits.filter((edit) => edit.note !== EDIT_KEPT)
  const redrawn = changed.some((edit) => editGroup(edit.note) !== 'latar')
  const original = changed.find((edit) => edit.url)
  const kept = changed.length < edits.length && <p className="text-xs text-pretty text-ink-muted">{t('kept')}</p>
  if (changed.length === 0) return kept
  return (
    <section aria-label={t('compare')} className="rounded-xl border border-hairline bg-white p-3">
      <div className="flex gap-2">
        {original && <Side src={original.url!} label={t('before')} />}
        <Side src={image} label={t('after', { change: nameOf(changed[0].note) })} />
      </div>
      {kept && <div className="mt-2">{kept}</div>}
      {redrawn && <p className="mt-2 text-xs text-pretty text-ink-muted">{t('warn')}</p>}
      {onBack && (
        <>
          <button type="button" onClick={onBack} className={`${SECONDARY} mt-2 w-full`}>{t('back')}</button>
          <p className="mt-1.5 text-center text-xs text-ink-muted">{cost ? t('cost', { share: cost }) : t('costTrial')}</p>
        </>
      )}
    </section>
  )
}

const Side = ({ src, label }: { src: string; label: string }) => (
  <figure className="min-w-0 flex-1">
    <span className="relative block aspect-[4/5] overflow-hidden rounded-lg bg-zinc-100"><MediaImage src={src} alt="" className="absolute inset-0 size-full object-contain" /></span>
    <figcaption className="mt-1 truncate text-xs text-ink-muted" title={label}>{label}</figcaption>
  </figure>
)
