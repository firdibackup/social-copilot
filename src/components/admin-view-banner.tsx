import { cookies } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { adminView, signedInUser, isAdmin } from '@/lib/auth'
import { ADMIN_VIEW_COOKIE } from '@/lib/admin-view-token'

export async function AdminViewBanner() {
  if (!(await cookies()).has(ADMIN_VIEW_COOKIE)) return null
  const admin = await signedInUser()
  if (!admin || !isAdmin(admin)) return null
  const view = await adminView()
  const t = await getTranslations('admin.view')
  return <div role="status" className="fixed bottom-16 left-3 right-3 z-[100] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 shadow-lg md:bottom-4 md:left-auto md:max-w-xl">
    <span>{view ? t('active', { email: view.email }) : t('expired')}</span>
    <form action="/api/admin/view" method="post">
      <input type="hidden" name="intent" value="stop" />
      <button className="min-h-11 rounded-lg border border-amber-400 px-3 font-medium" type="submit">{t('stop')}</button>
    </form>
  </div>
}
