import 'server-only'
import { notFound } from 'next/navigation'
import { currentUser, requireAccount, type AccountScope } from '../auth'
import { canUseVideo } from './access'

/** requireAccount() for the video editor. Anyone without access gets a 404. Call it outside any try. */
export async function requireVideo(): Promise<AccountScope> {
  const user = await currentUser()
  if (user && !(await canUseVideo(user))) notFound()
  return requireAccount()
}
