import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { IntlMessages } from '@/i18n/client-messages'
import { TemplateGallery } from './template-gallery'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('editor.designEditor')
  return { title: t('setsTitle') }
}

/** The built-in template sets; the data ships with the app, so there is nothing to load before the gallery. */
export default function TemplatePage() {
  return <IntlMessages namespaces={['common', 'editor']}><TemplateGallery /></IntlMessages>
}
