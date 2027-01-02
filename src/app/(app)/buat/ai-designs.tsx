'use client'

import { Check, ChevronRight, ImagePlus, RefreshCw, UserRound, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { OtherAccountPosts, OwnPosts, UploadReferences } from '@/app/(app)/(halaman)/brand/references-panel'
import { MediaImage } from '@/components/media-image'
import { InstagramIcon } from '@/components/platform-icons'
import { MAX_REFERENCES, type BrandReference } from '@/lib/brand-options'
import { TemplateGallery } from './acuan-pool-panel'
import { AUTO_STYLE, groupReference, type AiStyle } from './design-panel'
import { AI_STYLES, aiTile, LookCover, useLookText, type LookSource } from './design-picker'
import type { AcuanState } from './reference-picker'

/** Covers the card shows before "Semua post". */
const SHOWN = 4
const PILL = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-hairline bg-white px-4 text-[13px] font-semibold text-ink transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-60 md:min-h-10'
const WAY = 'flex min-h-16 w-full items-center gap-3 rounded-xl border border-accent/40 bg-white px-4 py-2.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:cursor-not-allowed disabled:opacity-60'
const FRAME = (on: boolean) => `relative block overflow-hidden rounded-xl bg-white ${on
  ? 'shadow-[0_0_0_2px_var(--color-white),0_0_0_4px_var(--color-accent)]'
  : 'shadow-[0_0_0_1px_var(--color-hairline)] group-enabled:group-hover:shadow-[0_0_0_2px_var(--color-accent)]'} group-focus-visible:shadow-[0_0_0_3px_var(--color-accent)]`
const CHECK = <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent text-white ring-2 ring-white"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>

/** The owner's own carousels first, then their single posts, then what they took from elsewhere. */
export function orderedGroups(groups: readonly BrandReference[]): BrandReference[] {
  const rank = (group: BrandReference) => (group.source === 'instagram' ? (group.images.length > 1 ? 0 : 1) : 2)
  return [...groups].sort((a, b) => rank(a) - rank(b))
}

/** The covers on show: one picked behind "Semua post" comes first, so what is in use is always in sight. */
export function shownGroups(groups: readonly BrandReference[], picked: string | null): BrandReference[] {
  const ordered = orderedGroups(groups)
  const first = ordered.slice(0, SHOWN)
  const used = ordered.find((group) => groupReference(group.id) === picked)
  return used && !first.includes(used) ? [used, ...first.slice(0, SHOWN - 1)] : first
}

type Sheet = 'posts' | 'account' | 'gallery' | 'size' | null

interface AiDesignsProps extends LookSource {
  acuan: AcuanState
  /** The connected account; null while none is. */
  instagramUsername: string | null
  onChange: (style: AiStyle) => void
  disabled: boolean
  /** Colours, picture size and logo behind one link; null where they already stand beside. */
  options: ReactNode | null
}

/**
 * The tab Desain AI: an Instagram design first, then Carousely's examples, then a style. One choice across the three;
 * a tap on the one in use puts it back to Otomatis.
 */
export function AiDesigns({ acuan, instagramUsername, onChange, disabled, options, ...source }: AiDesignsProps) {
  const t = useTranslations('editor.design.ways')
  const look = source.choice.mode === 'ai' ? aiTile(source.choice.style, source.groups) : null
  const textOf = useLookText()
  const nameOf = (item: string) => textOf('ai', item, source).name
  const [sheet, setSheet] = useState<Sheet>(null)
  // The page is kept alive when it is left: a sheet still open there would block the next one.
  useLayoutEffect(() => () => setSheet(null), [])
  const groups = acuan.data?.groups ?? []
  const shown = shownGroups(groups, look)
  const room = MAX_REFERENCES - groups.length
  const tap = (item: string) => onChange(item === look ? AUTO_STYLE : item as AiStyle)
  const choose = (item: AiStyle) => { setSheet(null); onChange(item) }
  const picked = source.ready.find((item) => item.reference === look)
  const row = [...source.ready.filter((item) => item.topic), ...source.ready.filter((item) => !item.topic)].slice(0, 6)
  const examples = picked && !row.includes(picked) ? [picked, ...row] : row
  const upload = <UploadReferences disabled={disabled || room <= 0} label={t('ig.upload')} className={PILL} />
  const account = (
    <button type="button" onClick={() => setSheet('account')} disabled={disabled} className={PILL}>
      <UserRound size={16} aria-hidden="true" />{t('ig.other')}
    </button>
  )

  return (
    <div className="space-y-5">
      <section aria-label={t('ig.title')} className="rounded-[14px] border border-accent/30 bg-accent-soft/50 p-3.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-64">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><InstagramIcon size={18} className="shrink-0 text-accent" />{t('ig.title')}</h3>
            <p className="mt-1 text-[13px] leading-snug text-pretty text-ink-muted">{t('ig.hint')}</p>
          </div>
          {groups.length > 0 && <div className="flex gap-2 max-md:hidden">{account}{upload}</div>}
        </div>
        {acuan.loading ? (
          <div role="status" aria-label={t('ig.loading')} className="mt-3 flex gap-2.5 overflow-hidden">
            {Array.from({ length: SHOWN }, (_, index) => <span key={index} className="h-[164px] w-24 shrink-0"><span className="block h-[120px] animate-pulse rounded-xl bg-zinc-200/70 motion-reduce:animate-none" /></span>)}
          </div>
        ) : groups.length > 0 ? (
          <>
            <div className="-mx-1 mt-3 flex gap-2.5 overflow-x-auto px-1 pt-1 pb-1 [scrollbar-width:none]">
              {shown.map((group) => <Cover key={group.id} group={group} name={nameOf(groupReference(group.id))} on={groupReference(group.id) === look} disabled={disabled} onPick={() => tap(groupReference(group.id))} />)}
              {(groups.length > SHOWN || instagramUsername) && (
                <button type="button" onClick={() => setSheet('posts')} disabled={disabled}
                  className="flex h-[120px] w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-accent/50 px-2 text-center text-[13px] leading-snug font-semibold text-accent-deep transition-colors hover:border-accent hover:bg-white disabled:opacity-60">
                  <ChevronRight size={18} aria-hidden="true" />{t('ig.all', { count: groups.length })}
                </button>
              )}
            </div>
            {shown.some((group) => groupReference(group.id) === look) && <p role="status" className="mt-2 text-[13px] text-pretty text-accent-deep">{t('ig.used')}</p>}
            <div className="mt-2 flex flex-wrap gap-2 md:hidden">{account}{upload}</div>
          </>
        ) : (
          <div className="mt-3 space-y-2">
            {acuan.error
              ? <p role="alert" className="flex flex-wrap items-center gap-x-3 text-[13px] text-ink">{t('ig.failed')}<button type="button" onClick={acuan.retry} className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-accent hover:underline"><RefreshCw size={14} aria-hidden="true" />{t('ig.retry')}</button></p>
              : instagramUsername && <p className="text-[13px] text-pretty text-ink">{t('ig.empty')}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setSheet('account')} disabled={disabled} className={WAY}>
                <UserRound size={20} className="shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0"><span className="block text-sm font-semibold text-ink">{t('ig.off.account')}</span><span className="block text-xs text-pretty text-ink-muted">{t('ig.off.accountHint')}</span></span>
              </button>
              <UploadReferences disabled={disabled} className={WAY}
                label={<span className="min-w-0"><span className="block text-sm font-semibold text-ink">{t('ig.off.upload')}</span><span className="block text-xs text-pretty text-ink-muted">{t('ig.off.uploadHint')}</span></span>} />
            </div>
          </div>
        )}
        {room <= 0 && <p className="mt-2 text-[13px] text-pretty text-ink-muted">{t('ig.full', { max: MAX_REFERENCES })}</p>}
      </section>

      {(acuan.loading || examples.length > 0) && (
        <section aria-label={t('gallery.title')}>
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 flex-1 text-sm font-semibold text-ink">{t('gallery.title')}</h3>
            <button type="button" onClick={() => setSheet('gallery')} disabled={disabled || !acuan.data} className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-60">
              <span className="max-sm:hidden">{t('gallery.all')}</span><span className="sm:hidden">{t('gallery.allShort')}</span><ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pt-1 pb-1 [scrollbar-width:none]">
            {acuan.loading
              ? Array.from({ length: 6 }, (_, index) => <span key={index} className="h-[136px] w-[84px] shrink-0 md:w-[88px]"><span className="block aspect-[4/5] animate-pulse rounded-xl bg-zinc-100 motion-reduce:animate-none" /></span>)
              : examples.map((item) => {
                const on = item.reference === look
                return (
                  <button key={item.reference} type="button" aria-pressed={on} disabled={disabled} onClick={() => tap(item.reference)} className="group w-[84px] shrink-0 text-left focus-visible:outline-none disabled:opacity-60 md:w-[88px]">
                    <span className={FRAME(on)}><MediaImage src={item.cover} className="aspect-[4/5] w-full bg-accent-soft object-cover" />{on && CHECK}</span>
                    <span className={`mt-1.5 line-clamp-2 text-[13px] leading-snug font-medium ${on ? 'text-accent-deep' : 'text-ink'}`}>{nameOf(item.reference)}</span>
                  </button>
                )
              })}
          </div>
        </section>
      )}

      <section aria-label={t('style.title')}>
        <h3 className="text-sm font-semibold text-ink">{t('style.title')}</h3>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {AI_STYLES.map((style) => {
            const on = style === look
            return (
              <button key={style} type="button" aria-pressed={on} disabled={disabled} onClick={() => onChange(on ? AUTO_STYLE : style)}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full bg-white py-1 pr-3.5 pl-1.5 text-[13px] font-medium transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 md:min-h-10 ${on ? 'text-accent-deep shadow-[0_0_0_2px_var(--color-accent)]' : 'text-ink shadow-[0_0_0_1px_var(--color-zinc-300)] enabled:hover:shadow-[0_0_0_1px_var(--color-accent)]'}`}>
                <span className="flex size-7 shrink-0 items-center overflow-hidden rounded-full"><span className="w-full shrink-0"><LookCover mode="ai" look={style} width={56} {...source} /></span></span>
                {nameOf(style)}
                {on && <Check size={14} strokeWidth={3} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      </section>

      {options && (
        <button type="button" onClick={() => setSheet('size')} disabled={disabled} className="-my-2 inline-flex min-h-11 items-center gap-0.5 text-[13px] font-semibold text-accent hover:underline disabled:opacity-60">{t('size')}<ChevronRight size={15} aria-hidden="true" /></button>
      )}

      <SheetDialog open={sheet !== null} wide={sheet === 'gallery' || sheet === 'posts'} title={sheet === 'gallery' ? null : sheet === 'posts' ? t('ig.allTitle') : sheet === 'account' ? t('ig.other') : t('size')} closeLabel={t('close')} onClose={() => setSheet(null)}>
        {sheet === 'size' && <div className="space-y-5">{options}</div>}
        {sheet === 'account' && (room > 0
          ? <OtherAccountPosts room={room} imported={new Set(groups.flatMap((group) => group.permalink ?? []))} onDone={() => setSheet(null)} />
          : <p className="text-sm text-pretty text-ink">{t('ig.full', { max: MAX_REFERENCES })}</p>)}
        {sheet === 'posts' && (
          <AllPosts groups={orderedGroups(groups)} look={look} nameOf={nameOf} room={room} connected={instagramUsername !== null} onPick={(id) => choose(groupReference(id))} onDone={() => setSheet(null)} />
        )}
        {sheet === 'gallery' && acuan.data && (
          <TemplateGallery packs={acuan.data.packs} style="" single initial={look?.startsWith('pack:') ? [look] : []} onDone={(packs) => (packs ? choose(packs[0] as AiStyle) : setSheet(null))} />
        )}
      </SheetDialog>
    </div>
  )
}

function Cover({ group, name, on, disabled, onPick, wide = false }: { group: BrandReference; name: string; on: boolean; disabled: boolean; onPick: () => void; wide?: boolean }) {
  return (
    <button type="button" aria-pressed={on} disabled={disabled} onClick={onPick} title={name} className={`group min-w-0 self-start text-left focus-visible:outline-none disabled:opacity-60 ${wide ? '' : 'w-24 shrink-0'}`}>
      <span className={FRAME(on)}>
        {group.images[0] && <MediaImage src={group.images[0].url} className="aspect-[4/5] w-full bg-accent-soft object-cover" />}
        {on && CHECK}
      </span>
      <span className={`mt-1.5 line-clamp-2 text-[13px] leading-snug font-medium [overflow-wrap:anywhere] ${on ? 'text-accent-deep' : 'text-ink'}`}>{name}</span>
    </button>
  )
}

/** Every design the brand keeps, and the way to bring another of its own posts in. */
function AllPosts({ groups, look, nameOf, room, connected, onPick, onDone }: {
  groups: BrandReference[]; look: string | null; nameOf: (reference: string) => string; room: number; connected: boolean; onPick: (id: string) => void; onDone: () => void
}) {
  const t = useTranslations('editor.design.ways')
  const [more, setMore] = useState(groups.length === 0)
  const mine = groups.filter((group) => group.source === 'instagram')
  const others = groups.filter((group) => group.source !== 'instagram')
  const grid = (items: BrandReference[]) => (
    <div className="grid grid-cols-3 gap-3 p-1 sm:grid-cols-5 lg:grid-cols-6">
      {items.map((group) => <Cover key={group.id} wide group={group} name={nameOf(groupReference(group.id))} on={groupReference(group.id) === look} disabled={false} onPick={() => onPick(group.id)} />)}
    </div>
  )
  return (
    <div className="space-y-5">
      {mine.length > 0 && <section><h3 className="mb-2 text-sm font-semibold text-ink">{t('ig.mine')}</h3>{grid(mine)}</section>}
      {others.length > 0 && <section><h3 className="mb-2 text-sm font-semibold text-ink">{t('ig.others')}</h3>{grid(others)}</section>}
      {connected && room > 0 && (more
        ? <section><h3 className="mb-2 text-sm font-semibold text-ink">{t('ig.more')}</h3><OwnPosts room={room} imported={new Set(groups.flatMap((group) => group.permalink ?? []))} onDone={onDone} /></section>
        : <button type="button" onClick={() => setMore(true)} className={PILL}><ImagePlus size={16} aria-hidden="true" />{t('ig.more')}</button>)}
    </div>
  )
}

function SheetDialog({ open, wide, title, closeLabel, onClose, children }: { open: boolean; wide: boolean; title: string | null; closeLabel: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open) dialog.current?.close()
  }, [open])
  return (
    <dialog ref={dialog} onClose={(event) => { if (event.target === event.currentTarget) onClose() }} aria-label={title ?? undefined}
      className={`m-auto flex-col overflow-hidden rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px] open:flex max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none ${wide ? 'h-[min(50rem,calc(100%-2rem))] w-[min(66rem,calc(100%-2rem))] max-sm:h-[92dvh]' : 'max-h-[min(44rem,calc(100%-2rem))] w-[min(34rem,calc(100%-2rem))]'}`}>
      {title && (
        <div className="flex shrink-0 items-center gap-1 border-b border-hairline px-4 py-2 sm:px-5">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink"><X size={18} aria-hidden="true" /></button>
        </div>
      )}
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] ${title ? 'p-4 sm:p-5' : ''}`}>{open && children}</div>
    </dialog>
  )
}
