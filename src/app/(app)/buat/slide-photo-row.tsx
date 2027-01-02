import { LoaderCircle, Sparkles, TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'
import { askedEdit } from '@/lib/photo-edit-options'
import { PhotoEditPanel, usePhotoEditName } from './photo-edit'
import { photoKind } from './slide-photo-options'
import { SaveAttachment } from './save-attachment'
import { PhotoTag, TAG, TagImage } from './slide-photo-tag'
import { Thumbnail } from './thumbnail'
import type { SlidePhotos } from './use-slide-photos'

const LINE_BUTTON = 'min-h-11 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent md:min-h-8'

/** The one line under a slide's picture instruction: the photo it will show, or that the AI draws it. Not for a slide whose design has no room for one. */
export function SlidePhotoRow({ tools, index, readOnly, asked, onLook }: { tools: SlidePhotos; index: number; readOnly: boolean; /** Mimo just changed this slide. */ asked: boolean; onLook?: () => void }) {
  const t = useTranslations('editor.slidePhotos')
  const add = useRef<HTMLButtonElement>(null)
  const nameOf = usePhotoEditName()
  const [editing, setEditing] = useState<string | null>(null)
  const number = index + 1
  const photos = tools.slides?.[index]?.photos
  const list = photos?.list ?? []
  const room = tools.room(index)

  if (!photos && !tools.ready) {
    return <p role="status" className="mt-2 flex h-11 items-center gap-2 text-xs text-ink-muted md:h-9"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" />{t('loading')}</p>
  }

  const offer = readOnly ? null : tools.offer(index)
  const undo = readOnly ? null : tools.undo(index)
  const alive = list.filter((photo) => !tools.isDeleted(photo.id))
  const several = list.length > 1
  const titleOf = (id: string) => {
    const asset = tools.photo(id)
    return id === 'attachment' ? t('attachment') : (asset && tools.name(asset)) ?? t('photo')
  }
  const says = tools.slides?.[index]?.visual ?? ''
  const changing = readOnly ? undefined : alive.find((photo) => photo.id === editing)
  // The note asks for another photo than the one that will be shown: nothing changes by itself.
  const asks = !readOnly && !changing && alive.length === 1 && alive[0].use === 'original' ? askedEdit(says, tools.edits(alive[0].id)) : null
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2">
        {list.map((photo) => {
          if (tools.isDeleted(photo.id)) {
            return (
              <button key={photo.id} type="button" disabled={readOnly} onClick={() => tools.pick(index, photo.id)} aria-label={t('deleted')} title={t('deleted')}
                className={`${TAG} border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 ${several ? 'w-11 shrink-0 justify-center px-0 md:w-auto md:max-w-[120px] md:px-2.5' : ''}`}>
                <TriangleAlert size={15} className="shrink-0" aria-hidden="true" />
                <span className={`min-w-0 truncate underline underline-offset-2 ${several ? 'hidden md:inline' : ''}`}>{t('deleted')}</span>
              </button>
            )
          }
          const asset = tools.photo(photo.id)
          const attached = photo.id === 'attachment'
          const fits = alive.indexOf(photo) < room
          const own = photos?.by === 'owner'
          const edits = tools.edits(photo.id)
          const change = photo.use === 'ai' && edits.length > 0 ? photo.note ?? '' : null
          return (
            <PhotoTag key={photo.id}
              several={several}
              kind={asset && (asset.group || asset.origin === 'ai') ? t(`kinds.${photoKind(asset)}`) : null}
              name={titleOf(photo.id)}
              image={<TagImage id={photo.id} src={attached ? tools.attachment : asset?.url ?? null} />}
              large={<TagImage large id={photo.id} src={attached ? tools.attachment : asset?.url ?? null} />}
              number={number}
              own={own || attached}
              reason={t(attached ? 'reasonAttachment' : own ? 'reasonMine' : 'reasonAuto')}
              warning={fits ? null : { short: t('noRoom'), text: t('noRoomHint', { number, count: room }) }}
              readOnly={readOnly}
              releaseLabel={t(list.length === 1 ? 'letAi' : 'remove')}
              releaseNote={attached ? null : t(list.length === 1 ? 'removeNote' : 'removeOneNote')}
              change={change === null ? null : nameOf(change)}
              edit={edits.length > 0 && fits ? { note: change, onEdit: () => setEditing(photo.id), onOriginal: () => tools.edit(index, photo.id, null) } : null}
              more={attached && tools.attachment ? <SaveAttachment src={tools.attachment} onSaved={tools.onSaved} /> : null}
              onLook={onLook}
              onChange={() => tools.pick(index, photo.id)}
              onRelease={() => {
                tools.remove(index, photo.id)
                requestAnimationFrame(() => add.current?.focus({ preventScroll: true }))
              }}
            />
          )
        })}
        {list.length === 0 && (
          <span title={t('aiHint')} className={`${TAG} border-hairline bg-white text-ink-muted`}><Sparkles size={15} className="shrink-0 text-accent" aria-hidden="true" />{t('ai')}</span>
        )}
        {!readOnly && alive.length < room && list.length < 3 && (
          <button ref={add} type="button" onClick={() => tools.pick(index)} aria-label={t('addLabel', { number })}
            className="inline-flex h-11 shrink-0 items-center rounded-full border border-dashed border-zinc-300 px-3 text-xs font-medium whitespace-nowrap text-ink-muted transition-colors hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:h-9">
            {t('add')}
          </button>
        )}
      </div>
      {several && alive.length > room && <p className="mt-1.5 text-xs text-ink-muted">{t('noRoomRow', { number, count: room })}</p>}
      {list.length > 0 && alive.length === 0 && <p className="mt-1.5 text-xs text-ink-muted">{t('deletedNote')}</p>}
      {changing && (
        <PhotoEditPanel key={changing.id} name={titleOf(changing.id)} note={changing.use === 'ai' ? changing.note ?? '' : ''} groups={tools.edits(changing.id)} first={askedEdit(says, tools.edits(changing.id))}
          onApply={(note) => { tools.edit(index, changing.id, note); setEditing(null) }} onCancel={() => setEditing(null)} />
      )}
      {asks && !offer && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-ink">
          {t(asked ? 'edit.offer' : 'edit.mismatch')}
          <button type="button" onClick={() => setEditing(alive[0].id)} className={`${LINE_BUTTON} text-accent`}>{t('edit.start')}</button>
        </p>
      )}
      {asked && !readOnly && !offer && !asks && !changing && !undo && alive.length > 0 && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-ink">
          {t('same')}
          <button type="button" onClick={() => tools.pick(index, alive[0].id)} className={`${LINE_BUTTON} text-accent`}>{t('offerYes')}</button>
        </p>
      )}
      {offer && (
        <div className="mt-2 flex items-start gap-2">
          <Thumbnail id={offer.id} src={offer.url} size={96} className="size-7 shrink-0 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="pt-1 text-sm leading-5 text-pretty text-ink">{t(list.length > 0 ? 'offer' : 'offerNew', { name: tools.name(offer) ?? t('photo') })}</p>
            <p className="flex flex-wrap items-center gap-x-4">
              <button type="button" onClick={() => tools.takeOffer(index, offer.id)} className={`${LINE_BUTTON} text-accent`}>{t(list.length > 0 ? 'offerYes' : 'offerNewYes')}</button>
              <button type="button" onClick={() => tools.keep(index)} className={`${LINE_BUTTON} text-ink-muted`}>{t('keep')}</button>
            </p>
          </div>
        </div>
      )}
      <p role="status" aria-live="polite" className={undo ? 'mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink-muted' : 'sr-only'}>
        {undo && (
          <>
            <span>{t(undo.did === 'edit' ? 'edit.done' : undo.did === 'original' ? 'edit.undone' : undo.did === 'put' ? (undo.first ? 'placed' : 'swapped') : list.length === 0 ? 'removed' : 'removedOne')}</span>
            <button type="button" onClick={undo.run} className={`${LINE_BUTTON} text-accent`}>{t('undo')}</button>
          </>
        )}
      </p>
    </div>
  )
}
