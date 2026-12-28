import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { describeError } from '@/lib/errors'
import { canMakeReels } from '@/lib/video/access'
import { requireVideo } from '@/lib/video/require-video'
import type { VideoProjectSummary } from '@/lib/video/options'
import { listVideoProjects } from '@/lib/video/projects'
import { VideoList } from './video-list'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('video.list')
  return { title: t('title') }
}

export default async function VideoPage() {
  const t = await getTranslations('video.list')
  return <Suspense fallback={<LoadingState label={t('loading')} />}><Projects /></Suspense>
}

async function Projects() {
  const scope = await requireVideo()
  const [locale, reels] = await Promise.all([getLocale(), canMakeReels(scope.userId).catch((cause: unknown) => {
    console.error('[video] sakelar Reels gagal dibaca:', describeError(cause))
    return false
  })])
  let projects: VideoProjectSummary[] | null = null
  try {
    projects = await listVideoProjects(scope)
  } catch (cause) {
    console.error('[video] daftar proyek gagal dimuat:', describeError(cause))
  }
  return <IntlMessages namespaces={['common', 'video']}><VideoList projects={projects} reels={reels} now={new Date().getTime()} locale={locale} /></IntlMessages>
}
