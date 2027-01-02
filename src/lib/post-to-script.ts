import 'server-only'
import { getContentJob, topicOf } from './content-jobs'
import { getIdea, saveIdeaScript } from './ideas'
import { allPicturesLost } from './lost-pictures'
import { parseParts, plainText } from './pola-gpt'
import { returnPostCharge } from './post-charge'
import { cleanScriptSlide, parseScript, type ScriptSlide } from './script-options'
import { db, unwrap } from './supabase'

/** The words of a slide as a script slide: what stands on it, without the markers of its layout. */
export function slideWords(headline: string): ScriptSlide | null {
  const parts = parseParts(headline)
  if (parts) return cleanScriptSlide({ title: parts.judul.join(' '), body: plainText(headline).split('\n').slice(parts.judul.length).join('\n') })
  const [title, ...body] = headline.split('\n').filter((line) => !line.startsWith('[sistem]')).map((line) => line.replace(/^\[\w+\]\s*/, ''))
  return cleanScriptSlide({ title, body: body.join('\n') })
}

/**
 * A carousel of which the image service made no picture stands as its script again, so the owner can pick another
 * design for the same words. What it cost goes back first. Null when a picture was made or is on its way after all.
 */
export async function reopenAsScript(userId: string, postId: string): Promise<string | null> {
  const job = await getContentJob(userId, postId)
  if (job?.kind !== 'content' || job.status !== 'ready') return null
  const slides = unwrap(await db().from('post_slides').select('status, error, headline').eq('user_id', userId).eq('post_id', postId)
    .order('position')) as { status: string; error: string | null; headline: string }[]
  if (!allPicturesLost(slides)) return null
  await returnPostCharge(userId, postId)
  const back = await topicOf(job)
  const ideaId = back.idea_id as string
  const written = Boolean((await getIdea(userId, ideaId))?.script)
  const parsed = written ? null : parseScript(job.payload.script ?? slides.map((slide) => slideWords(slide.headline)))
  if (parsed && 'script' in parsed) await saveIdeaScript(userId, ideaId, parsed.script)
  // Without a script it stands at its topic, which 'cancelled' leaves free to be made in any way.
  const status = written || (parsed && 'script' in parsed) ? 'ready' : 'cancelled'
  unwrap(await db().from('content_jobs').update({ ...back, status, error: null }).eq('post_id', postId).eq('user_id', userId).eq('kind', 'content'))
  unwrap(await db().from('post_slides').delete().eq('post_id', postId).eq('user_id', userId).eq('status', 'failed'))
  return ideaId
}
