import { Suspense, type ReactNode } from 'react'
import { WhatsappButton } from '@/components/whatsapp-button'

/**
 * Ordinary pages scroll as a whole inside the main card. Buat sits outside this group: it scrolls per column. So does
 * Mimo, whose message box and send button hold the bottom right that the WhatsApp button takes here.
 */
export default function HalamanLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative h-full">
      <div className="h-full overflow-y-auto px-4 py-6 md:px-8 md:py-8">{children}</div>
      <Suspense fallback={null}>
        <WhatsappButton aboveNav />
      </Suspense>
    </div>
  )
}
