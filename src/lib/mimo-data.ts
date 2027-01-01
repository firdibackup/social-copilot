import 'server-only'
import type { AccountScope } from './auth'
import { listProductGroups } from './assets'
import { getBrandKit, listReferenceOptions } from './brand'
import { getSession, listMessages, researchLimit } from './chat'
import { getActiveChatJob } from './chat-jobs'
import { getConnection } from './connection'
import { getDensityDefault } from './density'

export async function loadMimoConversation({ userId, accountId }: AccountScope, id: string) {
  const session = await getSession(userId, accountId, id)
  // Check account ownership before reading messages, which are scoped by user and session.
  if (!session) return { session: null, messages: [], activeJob: null }
  // The answer Mimo is still working on, if any: the chat follows it again after a reload (chat-jobs.ts).
  const [messages, activeJob] = await Promise.all([listMessages(userId, session.id), getActiveChatJob(userId, session.id)])
  return { session: { id: session.id }, messages, activeJob }
}

export async function loadMimoSupport({ userId, accountId }: AccountScope) {
  const [products, defaultDensity, references, researchDaily, kit, instagram] = await Promise.all([
    listProductGroups(userId, accountId),
    getDensityDefault(userId, accountId),
    listReferenceOptions(userId, accountId),
    researchLimit(userId),
    getBrandKit(userId, accountId),
    getConnection(userId),
  ])
  return {
    products: products.map(({ id, title, imageCount }) => ({ id, label: title, imageCount })),
    defaultDensity,
    references,
    /** Intel Kompetitor runs per day; 0 locks the switch. */
    researchDaily,
    /** What the bulk card's Desain panel shows, as in Buat: the brand's colours and names in the template previews. */
    brand: {
      colors: kit.colors ?? [],
      name: kit.name ?? '',
      website: kit.websiteUrl ?? null,
      handle: instagram?.username ?? '',
      /** The connected account's username, for the Acuan panel's Instagram entry; null until it is logged in. */
      instagram: instagram?.status === 'active' ? instagram.username : null,
    },
  }
}
