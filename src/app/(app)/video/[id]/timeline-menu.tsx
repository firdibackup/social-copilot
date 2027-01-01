'use client'

import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { cx, FOCUS, IconButton } from './controls'
import { hasLayer, type Shift } from '@/lib/video/engine/layers'
import { canLower } from '@/lib/video/stack'
import { useEditor } from './editor-context'
import { useModKey } from './shortcuts'
import { useCommands } from './timeline-commands'

export interface MenuEntry { label: string; keys: string; run: () => void; disabled?: boolean }

export const SHIFTS = [['front', 'mod ]'], ['forward', 'Alt ]'], ['backward', 'Alt ['], ['back', 'mod [']] as const satisfies readonly (readonly [Shift, string])[]

/** The ways to put an item over or under the others, or a clip on top of them; none for a sound. */
export function useLayerEntries() {
  const { doc, locked } = useEditor()
  const { order, lift, lower } = useCommands()
  const t = useTranslations('video.lapis')
  const mod = useModKey()
  return (id: string): MenuEntry[] => [
    ...(doc.clips.some((clip) => clip.id === id) ? [{ label: t('lift'), keys: 'Alt ↑', disabled: locked, run: () => lift(id) }] : []),
    ...(doc.overlays.some((item) => item.id === id && canLower(item)) ? [{ label: t('lower'), keys: 'Alt ↓', disabled: locked, run: () => lower(id) }] : []),
    ...(hasLayer(doc, [id]) ? SHIFTS.map(([where, keys]) => ({ label: t(where), keys: keys.replace('mod', mod), disabled: locked, run: () => order(where) })) : []),
  ]
}

/** The menu of a right click on an item. */
export function ContextMenu({ x, y, label, entries, close }: { x: number; y: number; label: string; entries: readonly MenuEntry[]; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const done = useRef(close)
  useEffect(() => { done.current = close })

  useLayoutEffect(() => {
    const menu = box.current!
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`
  }, [x, y])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) done.current() }
    const away = () => done.current()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', away)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', away)
      window.removeEventListener('blur', away)
      before?.focus()
    }
  }, [])

  const keys = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); return close() }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const items = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
  }

  return (
    <div ref={box} role="menu" aria-label={label} onKeyDown={keys} onContextMenu={(event) => event.preventDefault()}
      className="fixed z-50 min-w-60 rounded-xl border border-hairline bg-white p-1 shadow-[0_8px_28px_rgb(23_24_39/0.18)]">
      {entries.map((entry) => (
        <button key={entry.label} type="button" role="menuitem" disabled={entry.disabled} onClick={() => { close(); entry.run() }}
          className="flex h-9 w-full items-center justify-between gap-6 rounded-lg px-3 text-left text-[13px] text-ink hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none disabled:opacity-40">
          {entry.label}<kbd className="font-sans text-xs text-ink-muted">{entry.keys}</kbd>
        </button>
      ))}
    </div>
  )
}

const SHORTCUTS = [
  ['space', 'Space'], ['frame', '← →'], ['second', 'Shift ← →'], ['cuts', '↑ / ↓'], ['ends', 'Home / End'], ['split', 'K / S / mod B'], ['splitAll', 'mod Shift B'], ['marker', 'M'], ['import', 'mod I'], ['export', 'mod E'], ['trim', 'Q / W'], ['copy', 'mod C'], ['cutItems', 'mod X'], ['paste', 'mod V'], ['sides', '[ / ]'], ['nudge', 'Alt ← →'],
  ['duplicate', 'mod D'], ['remove', 'Delete / Backspace'], ['undo', 'mod Z / mod Y'], ['all', 'mod A'], ['group', 'mod G'], ['ungroup', 'mod Shift G'], ['combine', 'Alt G'], ['apart', 'Alt Shift G'], ['stack', 'Alt ↑ / Alt ↓'], ['layer', 'Alt ] / Alt ['], ['layerEnd', 'mod ] / mod ['], ['none', 'Esc'], ['text', 'T'], ['snap', 'N'],
  ['zoom', 'mod + / mod −'], ['fit', 'Shift Z'], ['fullscreen', 'F / mod Shift F'], ['move', '← ↑ → ↓'], ['help', '?'],
] as const

/** Every key of the editor, in a dialog. */
export function ShortcutsDialog({ close }: { close: () => void }) {
  const t = useTranslations('video.kanvas')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const mod = useModKey()
  return (
    <dialog ref={dialog} onClose={close} onClick={(event) => { if (event.target === event.currentTarget) close() }} aria-label={t('shortcuts')}
      className="m-auto max-h-[85dvh] w-[min(92vw,26rem)] rounded-2xl border border-hairline bg-white p-0 text-ink backdrop:bg-black/50">
      <div className="p-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{t('shortcuts')}</h2>
          <IconButton icon={X} label={t('close')} onClick={close} />
        </div>
        <dl>
          {SHORTCUTS.map(([what, key]) => (
            <div key={what} className="flex items-center justify-between gap-4 border-t border-hairline py-1.5 text-sm">
              <dt>{t(`keys.${what}`)}</dt>
              <dd><kbd className={cx('rounded bg-zinc-100 px-1.5 py-0.5 font-sans text-xs whitespace-nowrap', FOCUS)}>{key.replaceAll('mod', mod).replace('Space', t('spaceKey'))}</kbd></dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  )
}
