import type { Metadata } from 'next'
import { FeaturePage, featureMetadata } from '../feature-page'

export const generateMetadata = (): Promise<Metadata> => featureMetadata('ai-carousel-instagram')

export default function AiCarouselPage() {
  return <FeaturePage slug="ai-carousel-instagram" />
}
