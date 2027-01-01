import 'server-only'
import { parseLayerDoc } from './layer-doc'
import { db, unwrap } from './supabase'
import { siteHost } from './template-fill'
import { loadVideoAssets } from './video/media'
import { everyTracks } from './video/nested'
import { isVideoSite } from './video/options'
import { docAssetIds } from './video/timeline'
import { parseVideoDoc } from './video/validate'

/**
 * What TikTok's content sharing guidelines forbid an app to send, whatever its owner chose: a picture on which the app
 * put a logo or the brand's name or account (the templates do), and film taken from another platform. TikTok may delete
 * such a post or close the account.
 */
export type TikTokContentProblem = 'logo' | 'brand' | 'not_original'

/** Why TikTok would refuse what this post shows, or null. */
export async function postContentProblem(userId: string, postId: string): Promise<TikTokContentProblem | null> {
  const reel = unwrap(
    await db().from('post_videos').select('project_id').eq('user_id', userId).eq('post_id', postId).maybeSingle(),
  ) as { project_id: string | null } | null
  if (reel) return reel.project_id ? projectContentProblem(userId, reel.project_id) : null
  return slidesProblem(userId, postId)
}

/** The same for a video that has no post yet. */
export async function projectContentProblem(userId: string, projectId: string): Promise<TikTokContentProblem | null> {
  const row = unwrap(
    await db().from('video_projects').select('doc').eq('user_id', userId).eq('id', projectId).maybeSingle(),
  ) as { doc: unknown } | null
  if (!row) return null
  const doc = parseVideoDoc(row.doc)
  const { files } = await loadVideoAssets(userId, docAssetIds(doc))
  const sources = [
    ...everyTracks(doc).flatMap(({ clips }) => clips.map((clip) => clip.sourceUrl)),
    ...files.map((file) => file.source_url),
  ]
  return sources.some((source) => source && URL.canParse(source) && isVideoSite(new URL(source).hostname)) ? 'not_original' : null
}

/** A slide whose layers were edited is a new picture; the one it was made from tells whether it got a logo. */
async function slidesProblem(userId: string, postId: string): Promise<TikTokContentProblem | null> {
  const shown = (
    unwrap(await db().from('post_media').select('asset_id').eq('post_id', postId)) as { asset_id: string }[]
  ).map((photo) => photo.asset_id)
  if (shown.length === 0) return null
  const edited = unwrap(
    await db().from('slide_layers').select('original_asset_id, doc').eq('user_id', userId).in('asset_id', shown),
  ) as { original_asset_id: string | null; doc: unknown }[]
  const made = unwrap(
    await db()
      .from('post_slides')
      .select('asset_id, include_logo, headline')
      .eq('user_id', userId)
      .in('asset_id', [...shown, ...edited.flatMap((layer) => layer.original_asset_id ?? [])]),
  ) as { asset_id: string; include_logo: boolean; headline: string | null }[]
  if (made.some((slide) => slide.include_logo)) return 'logo'
  // The words of the drawn slide say nothing any more once its layers were edited.
  const drawn = made.filter((slide) => shown.includes(slide.asset_id))
  const texts = [...edited.flatMap((slide) => layerTexts(slide.doc)), ...drawn.flatMap((slide) => slide.headline?.split('\n') ?? [])]
  return texts.length > 0 && (await namesOwner(userId, texts)) ? 'brand' : null
}

function layerTexts(value: unknown): string[] {
  const parsed = parseLayerDoc(value)
  if ('error' in parsed) return []
  return parsed.doc.layers.flatMap((layer) => (layer.kind === 'text' && !layer.hidden ? [layer.text] : []))
}

/** A text that is only the brand's name or website, or one that shows its account. The name inside a sentence is content. */
async function namesOwner(userId: string, texts: string[]): Promise<boolean> {
  const [kits, accounts] = await Promise.all([
    db().from('brand_kit').select('name, website_url').eq('user_id', userId),
    db().from('instagram_connections').select('username').eq('user_id', userId),
  ])
  const handles = (unwrap(accounts) as { username: string | null }[]).flatMap(({ username }) => (username ? [plain(username)] : []))
  const names = (unwrap(kits) as { name: string | null; website_url: string | null }[])
    .flatMap((kit) => [plain(kit.name ?? ''), siteHost(kit.website_url ?? '').toLowerCase()])
    .filter(Boolean)
  return texts.map(plain).some(
    (text) =>
      names.includes(text) ||
      handles.some((handle) => text === handle || text.split(/[^\w.@]+/).some((word) => word.replace(/\.+$/, '') === `@${handle}`)),
  )
}

const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()
