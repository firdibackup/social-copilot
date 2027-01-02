import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

/** A dialog that comes up from the bottom on a phone. Its children exist only while it is open. */
export function SheetDialog({ open, wide, title, closeLabel, onClose, children }: { open: boolean; wide: boolean; title: string | null; closeLabel: string; onClose: () => void; children: ReactNode }) {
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
      {/* flex-auto, not flex-1: Safari counts flex-1's 0% as no height at all here and flattens the dialog. */}
      <div className={`min-h-0 flex-auto overflow-y-auto overscroll-contain [scrollbar-width:thin] ${title ? 'p-4 sm:p-5' : ''}`}>{open && children}</div>
    </dialog>
  )
}
