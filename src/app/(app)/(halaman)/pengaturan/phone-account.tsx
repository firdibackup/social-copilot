import { getTranslations } from 'next-intl/server'
import Link from 'next/link'
import { PiShieldCheck, PiSignOut } from 'react-icons/pi'
import { signOut } from '@/app/masuk/actions'

const ACTION = 'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ink-muted transition-colors duration-150 hover:bg-zinc-100 hover:text-ink'

/** Who is signed in, Admin and Keluar on a phone, which has no sidebar and no room for them in its header. */
export async function PhoneAccount({ email, admin }: { email: string; admin: boolean }) {
  const t = await getTranslations('shell')
  return (
    <section aria-label={t('account')} className="flex items-center gap-1 rounded-xl border border-hairline py-1 pr-1 pl-4 md:hidden">
      <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">{email}</span>
      {admin && (
        <Link href="/admin" className={ACTION}>
          <PiShieldCheck size={18} aria-hidden="true" />
          {t('admin')}
        </Link>
      )}
      <form action={signOut}>
        <button type="submit" data-logout className={ACTION}>
          <PiSignOut size={18} aria-hidden="true" />
          {t('signOut')}
        </button>
      </form>
    </section>
  )
}
