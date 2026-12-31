import { BrushCleaning, HardDrive } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { formatStorage, storageRooms, type StorageOverview, type StorageRoom } from '@/lib/storage-quota-options'
import { SECONDARY_BUTTON } from './ui'

const TONES = {
  ok: { bar: 'bg-accent', text: 'text-ink' },
  low: { bar: 'bg-amber-500', text: 'text-amber-800' },
  full: { bar: 'bg-red-600', text: 'text-red-700' },
}

interface StorageCardProps {
  /** Null when it couldn't be read: only the cleanup button shows. */
  storage: StorageOverview | null
  /** Whether the user has the video editor, whose files have a room of their own on a free account. */
  video: boolean
  /** Opens the cleanup; null while it is open. */
  onClean: (() => void) | null
}

/** How much room is left, what takes it up, and what happens once it is full. */
export function StorageCard({ storage, video, onClean }: StorageCardProps) {
  const t = useTranslations('assets.storageCard')
  const rooms = storage ? storageRooms(storage).filter((room) => video || room.kind !== 'video') : []
  const worst = rooms.some((room) => room.state === 'full') ? 'full' : rooms.some((room) => room.state === 'low') ? 'low' : null
  return (
    <section aria-labelledby="penyimpanan-judul" className="space-y-3 rounded-xl border border-hairline bg-paper p-4">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="penyimpanan-judul" className="flex items-center gap-2 text-sm font-semibold text-ink"><HardDrive size={16} aria-hidden="true" className="text-ink-muted" />{t('title')}</h2>
        {onClean && <button data-tour="aset-rapikan" type="button" onClick={onClean} className={`${SECONDARY_BUTTON} min-h-9 py-1`}><BrushCleaning size={15} aria-hidden="true" />{t('clean')}</button>}
      </div>
      {storage ? (
        <>
          <div className={rooms.length > 1 ? 'grid gap-4 sm:grid-cols-2 sm:gap-6' : ''}>
            {rooms.map((room) => <Meter key={room.kind} room={room} split={room.kind === 'all' && storage.video > 0 ? storage.video : null} />)}
          </div>
          {worst && <p role="status" className={`text-sm font-medium ${TONES[worst].text}`}>{t(worst)}</p>}
          <p className="text-xs leading-relaxed text-ink-muted">{t(video ? 'note' : 'notePhotos')}</p>
        </>
      ) : <p className="text-sm text-ink-muted">{t('unread')}</p>}
    </section>
  )
}

/** `split`: the bytes of the video files, when they share the room with the photos. */
function Meter({ room, split }: { room: StorageRoom; split: number | null }) {
  const t = useTranslations('assets.storageCard')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const size = (bytes: number) => formatStorage(bytes, locale)
  const used = t('used', { used: size(room.used), quota: size(room.quota) })
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm text-ink-muted">
          {room.kind !== 'all' && <span className="mr-1.5 font-medium text-ink">{t(`rooms.${room.kind}`)}</span>}
          <span className={`text-lg font-semibold tabular-nums ${TONES[room.state].text}`}>{t('left', { left: size(room.left) })}</span>
        </p>
        <p className="text-xs text-ink-muted tabular-nums">{used}</p>
      </div>
      <div role="meter" aria-label={t(`rooms.${room.kind}`)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={room.percent} aria-valuetext={used} className="h-2 overflow-hidden rounded-full bg-zinc-200">
        <div className={`h-full rounded-full ${TONES[room.state].bar}`} style={{ width: `${room.used > 0 ? Math.max(1, room.percent) : 0}%` }} />
      </div>
      {split !== null && <p className="text-xs text-ink-muted tabular-nums">{t('split', { photos: size(room.used - split), video: size(split) })}</p>}
    </div>
  )
}
