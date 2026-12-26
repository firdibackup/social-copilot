import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { describeError } from '@/lib/errors'
import { requireVideo } from '@/lib/video/access'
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
  const locale = await getLocale()
  let projects: VideoProjectSummary[] | null = null
  try {
    projects = await listVideoProjects(scope)
  } catch (cause) {
    console.error('[video] daftar proyek gagal dimuat:', describeError(cause))
  }
  return <IntlMessages namespaces={['common', 'video']}><VideoList projects={projects} now={new Date().getTime()} locale={locale} /></IntlMessages>
}
