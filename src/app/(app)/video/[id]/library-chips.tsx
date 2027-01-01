'use client'

import { useTranslations } from 'next-intl'
import { LIBRARY_GROUPS, type LibraryGroup } from '@/lib/video/library'
import { Chips } from './controls'

export type Shown = 'all' | LibraryGroup

/** The tabs of the Aset page, to find a file of the library by. `silent`: only what can be seen. */
export function LibraryChips({ value, onChange, silent }: { value: Shown; onChange: (value: Shown) => void; silent?: boolean }) {
  const t = useTranslations('video.media')
  return <Chips label={t('kind')} value={value} options={(['all', ...LIBRARY_GROUPS] as const).filter((key) => !silent || key !== 'audio').map((key) => [key, t(`groups.${key}`)] as const)} onChange={onChange} />
}
