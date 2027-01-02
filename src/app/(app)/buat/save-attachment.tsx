import { Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { prepareAndUpload } from '@/components/upload-button'
import { useStorageFull } from '@/components/storage-full'
import type { Asset } from '@/lib/assets'

/** Pictures saved on this page; the preview is made anew every time it opens. */
const saved = new Set<string>()

/** "Simpan ke Aset" for the attached picture, which otherwise belongs to this post alone. */
export function SaveAttachment({ src, onSaved }: { src: string; onSaved: (assets: Asset[]) => void }) {
  const t = useTranslations('editor.slidePhotos')
  const storageFull = useStorageFull()
  const [state, setState] = useState<'idle' | 'saving' | { error: string }>('idle')
  if (saved.has(src)) return <p role="status" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700"><Check size={14} aria-hidden="true" />{t('saved')}</p>

  async function save() {
    setState('saving')
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (char) => char.charCodeAt(0))
    const result = await prepareAndUpload(new File([bytes], 'lampiran.jpg', { type: 'image/jpeg' }))
    if ('error' in result) {
      setState(storageFull(result.error) ? 'idle' : { error: result.error })
      return
    }
    saved.add(src)
    setState('idle')
    onSaved([result.asset])
  }
  return (
    <div className="mt-3 border-t border-hairline pt-2">
      <button type="button" onClick={() => void save()} disabled={state === 'saving'} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline-offset-2 hover:underline disabled:opacity-60 md:min-h-8">
        {t(state === 'saving' ? 'saving' : 'save')}
      </button>
      <p className="text-xs text-ink-muted">{t('saveHint')}</p>
      {typeof state === 'object' && <p role="alert" className="mt-1 text-xs text-red-700">{state.error}</p>}
    </div>
  )
}
