import 'server-only'
import { getLocale, getTranslations } from 'next-intl/server'
import { resolveLocale } from '@/i18n/locale-config'
import { AiLimitError } from '@/lib/ai'
import type { AccountScope } from '@/lib/auth'
import { getContentLanguage } from '@/lib/brand'
import { describeError } from '@/lib/errors'
import { emptyDoc } from '@/lib/video/defaults'
import { VideoError } from '@/lib/video/error'
import { enqueueVideoJob, openReelProject } from '@/lib/video/jobs'
import { voicesFor, type VoiceName } from '@/lib/video/options'
import { SUPER_PRESETS, superPreset } from '@/lib/video/presets'
import { createVideoProject, deleteVideoProject } from '@/lib/video/projects'
import type { ReelPayload } from '@/lib/video/reel'
import { isGriefOrCrime } from '@/lib/video/reel-script'
import { isReelLength } from '@/lib/video/reel-text'
import { assertReelAffordable } from '@/lib/video/requests'

interface Trend { id: string; title: string; summary: string; url: string; source: string }

/** A Reels of this trend: the one that is still open, or a new project whose script is written first, for its owner to approve. `made` runs only for a new one. */
export async function startReel(
  scope: AccountScope, trend: Trend, { voice, music, textStyle, length, tiktok }: { voice?: VoiceName; music: boolean; textStyle?: unknown; length?: unknown; tiktok?: ReelPayload['tiktok'] }, made: () => Promise<void>,
): Promise<{ href: string }> {
  if (isGriefOrCrime(trend)) throw new VideoError('story_sensitive')
  const open = await openReelProject(scope, trend.id)
  if (open) return { href: `/video/${open}` }
  await assertReelAffordable(scope.userId)
  const language = await getContentLanguage(scope.userId, scope.accountId, resolveLocale(await getLocale()))
  const projectId = await createVideoProject(scope, {
    title: trend.title, doc: emptyDoc(), source: { trendId: trend.id, title: trend.title, url: trend.url, source: trend.source },
  })
  const payload: ReelPayload = { trendId: trend.id, language, voice: voice ?? voicesFor(language)[0].name, music, textStyle: (superPreset(textStyle) ?? SUPER_PRESETS[0]).id, length: isReelLength(length) ? length : 'ringkas', ...(tiktok ? { tiktok } : {}) }
  try {
    await enqueueVideoJob(scope, { kind: 'script', projectId, payload })
  } catch (error) {
    await deleteVideoProject(scope, projectId)
    // Another tab was first by a blink; the database lets only one through.
    const theirs = await openReelProject(scope, trend.id)
    if (theirs) return { href: `/video/${theirs}` }
    throw error
  }
  await made()
  return { href: `/video/${projectId}` }
}

export async function reelFailure(error: unknown): Promise<{ error: string }> {
  if (error instanceof AiLimitError) return { error: error.message }
  if (error instanceof VideoError) return { error: (await getTranslations('video'))(`errors.${error.code}`) }
  console.error('[boost] boost jadi reels gagal:', describeError(error))
  return { error: (await getTranslations('ideas'))('errors.reelFailed') }
}
