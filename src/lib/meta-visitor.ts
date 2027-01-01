import 'server-only'
import { cookies, headers } from 'next/headers'
import { describeError } from './errors'
import { hashEmail, type MetaVisitor } from './meta-capi'
import { CONSENT_COOKIE, parseConsent, trackingAllowed } from './meta-pixel'

const FBP = /^fb\.\d\.\d+\.\d+$/
const FBC = /^fb\.\d\.\d+\.[\w-]{1,500}$/
const text = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : undefined)

/** The visitor of this request unless they turned tracking off, else null. Reads cookies and headers; never throws. */
export async function consentedVisitor(email?: string): Promise<MetaVisitor | null> {
  try {
    const jar = await cookies()
    if (!trackingAllowed(parseConsent(jar.get(CONSENT_COOKIE)?.value))) return null
    const head = await headers()
    const fbp = jar.get('_fbp')?.value
    const fbc = jar.get('_fbc')?.value
    const referer = head.get('referer')
    return {
      ...(email && { em: hashEmail(email) }),
      ...(fbp && FBP.test(fbp) && { fbp }),
      ...(fbc && FBC.test(fbc) && { fbc }),
      ip: text(head.get('x-forwarded-for')?.split(',')[0]?.trim(), 64),
      ua: text(head.get('user-agent'), 500),
      url: text(referer?.startsWith('http') ? referer : undefined, 500),
    }
  } catch (error) {
    console.error('[meta] pengunjung tidak terbaca:', describeError(error))
    return null
  }
}
