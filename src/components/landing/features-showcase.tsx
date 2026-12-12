'use client'

import { MotionConfig } from 'framer-motion'
import { useSyncExternalStore } from 'react'
import { FeatureTour, type Stop } from './feature-tour'
import { MimoTour } from './mimo-tour'

const motionQuery = '(prefers-reduced-motion: reduce)'
function subscribeMotion(callback: () => void) {
  const query = matchMedia(motionQuery)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

/** /fitur: the home page's feature tour, with Mimo guiding it, and each feature's guide article linked. */
export function FeaturesShowcase({ guides }: { guides: { label: string; hrefs: Record<Stop, string> } }) {
  const motionEnabled = !useSyncExternalStore(subscribeMotion, () => matchMedia(motionQuery).matches, () => false)
  return <MotionConfig reducedMotion={motionEnabled ? 'user' : 'always'} transition={motionEnabled ? undefined : { duration: 0 }}>
    <FeatureTour motionEnabled={motionEnabled} guides={guides} />
    <MimoTour enabled={motionEnabled} />
  </MotionConfig>
}
