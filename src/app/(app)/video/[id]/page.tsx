import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { IntlMessages } from '@/i18n/client-messages'
import { getBrandVisual } from '@/lib/brand'
import { getConnection } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { isUuid } from '@/lib/params'
import { brandTint } from '@/lib/template-brand'
import { requireVideo } from '@/lib/video/require-video'
import { canUseStock } from '@/lib/video/stock'
import { VideoError } from '@/lib/video/error'
import { getVideoProject } from '@/lib/video/projects'
import { mayPublishReels } from '@/lib/video/reel-publish'
import { UnusableProject, VideoWorkspace } from './workspace'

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
  const [locale, connected, mayPublish, kit, stock, project] = await Promise.all([getLocale(), getConnection(scope.userId).catch((cause: unknown) => {
    console.error('[video] sambungan Instagram gagal dibaca:', describeError(cause))
    return undefined
  }), mayPublishReels(scope.userId).catch((cause: unknown) => {
    console.error('[video] sakelar terbit gagal dibaca:', describeError(cause))
    return false
  }), getBrandVisual(scope.userId, scope.accountId).catch((cause: unknown) => {
    console.error('[video] brand kit gagal dibaca:', describeError(cause))
    return null
  }), canUseStock(scope.userId).catch((cause: unknown) => {
    console.error('[video] sakelar pustaka aset gagal dibaca:', describeError(cause))
    return false
  }), getVideoProject(scope, id).catch((error: unknown) => {
    if (error instanceof VideoError && (error.code === 'project_missing' || error.code === 'project_broken')) return error.code
    throw error
  })])
  const instagram = connected === undefined ? undefined : connected?.status === 'active' ? { username: connected.username } : null
  const owner = { handle: connected?.username ?? '', brand: kit?.name ?? '', tint: brandTint(kit?.colors ?? []) }
  return <IntlMessages namespaces={['common', 'video']}>{typeof project === 'string' ? <UnusableProject code={project} /> : <VideoWorkspace project={project} locale={locale} instagram={instagram} mayPublish={mayPublish} owner={owner} stock={stock} />}</IntlMessages>
}
