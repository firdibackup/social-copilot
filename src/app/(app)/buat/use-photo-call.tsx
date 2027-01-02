import { ImagePlus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type SyntheticEvent } from 'react'
import { ATTACHED_PHOTO } from '@/lib/slide-photos'
import { CALL_ROWS, calledPhotos, photoCallAt } from './photo-call'
import { TagImage } from './slide-photo-tag'
import type { SlidePhotos } from './use-slide-photos'

interface PhotoCallInput {
  value: string
  /** The slide a called photo goes to. */
  index: number
  photos: SlidePhotos | undefined
  disabled: boolean
  /** The text with the photo's name where the call stood, and the photo itself. */
  onCall: (text: string, id: string) => void
  /** The text without the call: the photo is picked or uploaded in the picker. */
  onText: (text: string) => void
}

/**
 * Typing "@" in a text box offers the owner's photos by name. Arrows move, Enter or Tab takes one, Esc closes the list
 * and leaves the text. `onKeyDown` says whether the key was for the list, so Enter does not also send the message.
 */
export function usePhotoCall({ value, index, photos, disabled, onCall, onText }: PhotoCallInput) {
  const t = useTranslations('editor.slidePhotos')
  const listId = useId()
  const [caret, setCaret] = useState<number | null>(null)
  const [closed, setClosed] = useState<string | null>(null)
  const [marked, setMarked] = useState<{ query: string; at: number } | null>(null)

  const slide = photos?.slides?.[index]
  const call = slide && photos.ready && !disabled && caret !== null ? photoCallAt(value, Math.min(caret, value.length)) : null
  const found = call && slide && photos ? calledPhotos(slide, photos.library, photos.groups, call.query) : null
  const attached = Boolean(call && photos?.attachment && t('at.attachment').toLowerCase().startsWith(call.query.toLowerCase()))
  const shown = found?.photos.slice(0, CALL_ROWS) ?? []
  const many = (found?.photos.length ?? 0) > CALL_ROWS
  const rows: { key: string; id: string | null; name: string; src: string | null; note: string | null }[] = call && photos ? [
    ...shown.map((photo) => ({ key: photo.id, id: photo.id, name: photos.name(photo) ?? t('photo'), src: photo.url, note: photo.id === found?.best ? t('at.best') : null })),
    ...(attached ? [{ key: ATTACHED_PHOTO, id: ATTACHED_PHOTO, name: t('at.attachment'), src: photos.attachment, note: null }] : []),
  ] : []
  // A sentence that merely starts with "@" and a word nobody called a photo: after a space the list goes away.
  const open = call !== null && closed !== `${call.start}` && (rows.length > 0 || !call.query.includes(' '))
  const options = open ? [...rows, { key: 'picker', id: null, name: t(many ? 'at.more' : 'at.upload'), src: null, note: null }] : []
  const active = marked && marked.query === call?.query ? Math.min(marked.at, options.length - 1) : 0

  const see = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = event.currentTarget
    const next = selectionStart === selectionEnd ? selectionStart : null
    setCaret(next)
    if (next === null || !photoCallAt(event.currentTarget.value, next)) setClosed(null)
  }
  const take = (at: number, field: HTMLTextAreaElement | null) => {
    const option = options[at]
    if (!option || !call || !photos || caret === null) return
    const name = option.id === null ? '' : option.name
    const rest = value.slice(caret)
    const text = `${value.slice(0, call.start)}${name}${name && !/^\s/.test(rest) ? ' ' : ''}${rest}`
    setMarked(null)
    setCaret(null)
    if (option.id === null) {
      onText(text)
      photos.pick(index)
      return
    }
    onCall(text, option.id)
    // The cursor goes behind the name once the new text is in the box.
    const behind = call.start + name.length + 1
    requestAnimationFrame(() => field?.setSelectionRange(behind, behind))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      setMarked({ query: call.query, at: (active + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length })
    } else if ((event.key === 'Enter' && !event.shiftKey) || (event.key === 'Tab' && !event.shiftKey)) take(active, event.currentTarget)
    else if (event.key === 'Escape') setClosed(`${call.start}`)
    else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }

  const list: ReactNode = open && (
    <div className="my-1.5 overflow-hidden rounded-xl border border-hairline bg-white">
      <p className="px-2.5 pt-2 text-xs font-semibold text-ink-muted">{t('at.title')} · Slide {index + 1}</p>
      {rows.length === 0 && <p role="status" className="px-2.5 pt-1 text-xs text-ink-muted">{t('at.none')}</p>}
      <ul id={listId} role="listbox" aria-label={t('at.title')} className="max-h-[min(15rem,34dvh)] overflow-y-auto overscroll-contain p-1">
        {options.map((option, at) => (
          <li key={option.key} id={`${listId}-${at}`} role="option" aria-selected={at === active}
            // The text box keeps the cursor, and a phone its keyboard.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => { if (at !== active) setMarked({ query: call.query, at }) }}
            onClick={(event) => take(at, event.currentTarget.ownerDocument.activeElement as HTMLTextAreaElement | null)}
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm text-ink md:min-h-10 ${at === active ? 'bg-accent-soft' : ''}`}>
            {option.id === null
              ? <span className="grid size-[34px] shrink-0 place-items-center md:size-7"><ImagePlus size={16} className="text-ink-muted" aria-hidden="true" /></span>
              : <TagImage id={option.id} src={option.src} />}
            <span className="min-w-0 flex-1 truncate">{option.name}</span>
            {option.note && <span className="shrink-0 text-xs font-medium text-accent">{option.note}</span>}
          </li>
        ))}
      </ul>
    </div>
  )

  return {
    list,
    onKeyDown,
    field: {
      onSelect: see,
      onBlur: () => setCaret(null),
      ...(open && { 'aria-autocomplete': 'list' as const, 'aria-controls': listId, 'aria-activedescendant': `${listId}-${active}` }),
    },
    /** With the new text comes the new place of the cursor. */
    typed: (event: ChangeEvent<HTMLTextAreaElement>) => setCaret(event.target.selectionStart),
  }
}
