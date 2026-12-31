import type { Metadata } from 'next'
import { FeaturePage, featureMetadata } from '../feature-page'

export const generateMetadata = (): Promise<Metadata> => featureMetadata('automasi-instagram')

export default function AutomationPage() {
  return <FeaturePage slug="automasi-instagram" />
}
