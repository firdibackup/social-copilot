import type { DmPlatform } from '@/lib/inbox-rules'
import { InstagramIcon } from './instagram-icon'
import { TikTokIcon } from './tiktok-icon'

export const DM_PLATFORM_NAMES: Record<DmPlatform, string> = { instagram: 'Instagram', tiktok: 'TikTok' }

/** Which app a conversation or rule belongs to. `named` reads the name out where no text beside it does. */
export function DmPlatformIcon({ platform, size = 14, named = false }: { platform: DmPlatform; size?: number; named?: boolean }) {
  const Icon = platform === 'tiktok' ? TikTokIcon : InstagramIcon
  return (
    <>
      <Icon width={size} height={size} className="shrink-0" />
      {named && <span className="sr-only">{DM_PLATFORM_NAMES[platform]}</span>}
    </>
  )
}
