'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import type { Asset } from '@/lib/assets'

type Source = 'mine' | 'ai'

/** The photos of Aset for a picker, the owner's own apart from AI results, as on the Aset page. */
export function useAssetSource(library: Asset[]) {
  const [chosen, choose] = useState<Source | null>(null)
  const sets: Record<Source, Asset[]> = {
    mine: library.filter((asset) => asset.origin !== 'ai'),
    ai: library.filter((asset) => asset.origin === 'ai'),
  }
  // Without a choice, an account with AI results only doesn't open on an empty list.
  const source = chosen ?? (sets.mine.length === 0 && sets.ai.length > 0 ? 'ai' : 'mine')
  return { source, choose, assets: sets[source], counts: { mine: sets.mine.length, ai: sets.ai.length } }
}

export function AssetSourceSwitch({ source, counts, onChoose }: { source: Source; counts: Record<Source, number>; onChoose: (source: Source) => void }) {
  const t = useTranslations('editor.assetSource')
  return (
    <div role="group" aria-label={t('label')} className="flex flex-wrap gap-1.5">
      {(['mine', 'ai'] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={source === value}
          onClick={() => onChoose(value)}
          className={`min-h-9 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent ${source === value ? 'border-accent bg-accent-soft text-accent-deep' : 'border-hairline text-ink-muted hover:text-ink'}`}
        >
          {t(value)} <span className="tabular-nums">{counts[value]}</span>
        </button>
      ))}
    </div>
  )
}
