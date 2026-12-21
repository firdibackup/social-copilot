import { getTranslations } from 'next-intl/server'
import { connection } from 'next/server'
import { PiWhatsappLogoFill } from 'react-icons/pi'
import { getAppSettings } from '@/lib/app-settings'
import { whatsappLink } from '@/lib/whatsapp'

/**
 * The floating WhatsApp chat at the bottom right: the home page, the public pages and the dashboard, never the sign-in
 * pages. The number is the admin's (Admin › Pengaturan); an empty one hides the button. `aboveNav` lifts it over the
 * phone's bottom bar in the app. Render it inside <Suspense>.
 */
export async function WhatsappButton({ aboveNav = false }: { aboveNav?: boolean }) {
  // The admin's number is read per request, never frozen into the build.
  await connection()
  const { whatsappNumber } = await getAppSettings()
  if (!whatsappNumber) return null
  const t = await getTranslations('common.whatsapp')
  return (
    <a
      href={whatsappLink(whatsappNumber, t('message'))}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('label')}
      title={t('label')}
      className={`fixed right-4 z-30 inline-flex size-14 items-center justify-center rounded-full bg-[#1DA851] text-white shadow-[0_10px_30px_-8px_rgb(0_0_0/0.45)] transition-[background-color,transform] duration-150 hover:scale-105 hover:bg-[#178F44] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1DA851] md:right-6 md:bottom-6 ${aboveNav ? 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(1rem+env(safe-area-inset-bottom))]'}`}
    >
      <PiWhatsappLogoFill size={30} aria-hidden="true" />
    </a>
  )
}
