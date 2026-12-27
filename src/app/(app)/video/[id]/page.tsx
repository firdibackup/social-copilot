import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { getConnection } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { isUuid } from '@/lib/params'
import { requireVideo } from '@/lib/video/access'
import { VideoError } from '@/lib/video/error'
import { getVideoProject } from '@/lib/video/projects'
import { mayPublishReels } from '@/lib/video/reel-publish'
import { BrokenProject, VideoWorkspace } from './workspace'

type Props = PageProps<'/video/[id]'>

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('video.list')
  return { title: t('title') }
}

export default async function VideoEditorPage({ params }: Props) {
  const t = await getTranslations('video.editor')
  return <Suspense fallback={<LoadingState variant="editor" label={t('loading')} />}><Project params={params} /></Suspense>
}

async function Project({ params }: Pick<Props, 'params'>) {
  await connection()
  const scope = await requireVideo()
  const { id } = await params
  if (!isUuid(id)) notFound()
  const [locale, connected, mayPublish, project] = await Promise.all([getLocale(), getConnection(scope.userId).catch((cause: unknown) => {
    console.error('[video] sambungan Instagram gagal dibaca:', describeError(cause))
    return undefined
  }), mayPublishReels(scope.userId).catch((cause: unknown) => {
    console.error('[video] sakelar terbit gagal dibaca:', describeError(cause))
    return false
  }), getVideoProject(scope, id).catch((error: unknown) => {
    if (error instanceof VideoError && error.code === 'project_missing') return null
    if (error instanceof VideoError && error.code === 'project_broken') return 'broken' as const
    throw error
  })])
  if (!project) notFound()
  const instagram = connected === undefined ? undefined : connected?.status === 'active' ? { username: connected.username } : null
  return <IntlMessages namespaces={['common', 'video']}>{project === 'broken' ? <BrokenProject /> : <VideoWorkspace project={project} locale={locale} instagram={instagram} mayPublish={mayPublish} />}</IntlMessages>
}
