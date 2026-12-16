import 'server-only'
import { describeError } from './errors'
import { db, unwrap } from './supabase'

/**
 * Where a draft came from, for the draft → posted rate per mode (Shared/carousely/analitik/SPEC-ANALITIK-BUAT.md).
 * Written by the server only; the row outlives its draft (post_id becomes null) so deleted drafts still count.
 */
export interface PostOrigin {
  postId: string
  userId: string
  mode: 'template' | 'ai'
  templateSlug?: string | null
  pickedBy?: 'ai' | 'user' | null
  brandColors?: boolean
  source: PostSource
  trendIdeaId?: string | null
  coverFrom?: 'artikel' | 'aset' | 'ai' | 'teks' | null
  photoAiIllustration?: number
  slideCount: number
  photoAset?: number
  photoAi?: number
  photoEmpty?: number
  creditsShown?: number | null
  creditsCharged?: number | null
}

export type PostSource = 'manual' | 'boost' | 'momen'

const MOMENT_BRIEF = /^(Momen jualan|Sales moment):/

/** Boost for an idea made from a trend, momen for one made from a sales moment, else manual. */
export function postSource(idea: { trendId?: string | null }, brief: string): PostSource {
  if (idea.trendId) return 'boost'
  return MOMENT_BRIEF.test(brief) ? 'momen' : 'manual'
}

/** Records a draft's origin. Never fails the draft: a lost row is only logged. */
export async function recordPostOrigin(origin: PostOrigin): Promise<void> {
  try {
    unwrap(await db().from('post_origins').upsert({
      post_id: origin.postId,
      user_id: origin.userId,
      mode: origin.mode,
      template_slug: origin.templateSlug ?? null,
      picked_by: origin.pickedBy ?? null,
      brand_colors: origin.brandColors ?? true,
      source: origin.source,
      trend_idea_id: origin.trendIdeaId ?? null,
      cover_from: origin.coverFrom ?? null,
      photo_ai_illustration: origin.photoAiIllustration ?? 0,
      slide_count: Math.min(10, Math.max(1, origin.slideCount)),
      photo_aset: origin.photoAset ?? 0,
      photo_ai: origin.photoAi ?? 0,
      photo_empty: origin.photoEmpty ?? 0,
      credits_shown: origin.creditsShown ?? null,
      credits_charged: origin.creditsCharged ?? null,
    }, { onConflict: 'post_id' }))
  } catch (error) {
    console.error('[analitik] asal draft gagal dicatat:', describeError(error))
  }
}

/** "Ganti template" on one of the draft's slides: +1 on its origin row, when it has one. Only logged when it fails. */
export async function countTemplateSwap(userId: string, postId: string): Promise<void> {
  try {
    const row = unwrap(await db().from('post_origins').select('id, template_swaps').eq('post_id', postId).eq('user_id', userId).maybeSingle()) as
      { id: string; template_swaps: number } | null
    if (!row) return
    unwrap(await db().from('post_origins').update({ template_swaps: Math.min(32_767, row.template_swaps + 1) }).eq('id', row.id))
  } catch (error) {
    console.error('[analitik] ganti template gagal dihitung:', describeError(error))
  }
}
