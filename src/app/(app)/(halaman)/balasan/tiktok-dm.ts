import 'server-only'
import { describeError } from '@/lib/errors'
import { mayUseTikTokDm, tiktokDmLogin, type TikTokConnection } from '@/lib/tiktok-connection'

/** Null while this user isn't offered TikTok DMs, or when that can't be read: Balasan then works as before. */
export async function loadTikTokDm(userId: string, accountId: string): Promise<{ connection: TikTokConnection | null } | null> {
  try {
    return (await mayUseTikTokDm(userId)) ? { connection: await tiktokDmLogin.getConnection(userId, accountId) } : null
  } catch (error) {
    console.error('[balasan] koneksi DM TikTok gagal dimuat:', describeError(error))
    return null
  }
}
