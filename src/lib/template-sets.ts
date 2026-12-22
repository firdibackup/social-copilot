import 'server-only'
import { readJson } from './ai'
import { loadReferenceImage } from './brand'
import type { SlideRole } from './brand-options'
import { describeError } from './errors'
import type { TemplateMark } from './mark-options'
import type { ChatMessage } from './nine-router'
import { toSystemDataUrl } from './slide-image'
import { db, unwrap } from './supabase'
import {
  DEFAULT_SYSTEM, designSources, imageryPrompt, majorityImagery, parseImageryVote, parseTemplateSystem, readPrompt, type Imagery, type TemplateSystem,
} from './template-system'
import { loadTemplateImage } from './templates'

/** A post's template images, small enough to send all of them with every slide (SPEK-TEMPLATE-SISTEM §7). */
export interface DesignSet {
  templates: { role: SlideRole | 'single'; dataUrl: string }[]
  /** A Carousely template pack (another brand's design), not the owner's own reference. */
  pack: boolean
  /** Each image's small details (template packs only), stamped after a slide of its role is drawn. */
  marks: Partial<Record<SlideRole | 'single', TemplateMark[]>>
}

type DesignSlide = { role: SlideRole | null; example: string | null; referenceImageId: string | null }

/** The images of the designs these slides follow; null when they follow none or none can be loaded. */
export async function loadDesignSet(userId: string, slides: DesignSlide[]): Promise<DesignSet | null> {
  const sources = designSources(slides)
  if (!sources) return null
  const loaded = await Promise.all(sources.items.map(async (item) => {
    if (sources.pack) {
      const template = await loadTemplateImage(item.id, toSystemDataUrl)
      return template && { role: item.role, dataUrl: template.dataUrl, marks: template.marks }
    }
    const image = await loadReferenceImage(userId, item.id, toSystemDataUrl)
    return image && { role: item.role, dataUrl: image.dataUrl, marks: [] }
  }))
  const templates = loaded.filter((item) => item !== null)
  if (templates.length === 0) return null
  return {
    templates: templates.map(({ role, dataUrl }) => ({ role, dataUrl })),
    pack: sources.pack,
    marks: Object.fromEntries(templates.map((item) => [item.role, item.marks])),
  }
}

/** The design each slide of a post follows, as stored when it was made. */
export async function postDesignSlides(userId: string, postId: string): Promise<DesignSlide[]> {
  const rows: { role: SlideRole | null; example: string | null; reference_image_id: string | null }[] = unwrap(
    await db().from('post_slides').select('role, example, reference_image_id').eq('user_id', userId).eq('post_id', postId).order('position'),
  )
  return rows.map((row) => ({ role: row.role, example: row.example, referenceImageId: row.reference_image_id }))
}

/**
 * The template read once as one design system (tpl:baca): one vision request, asked again once when its answer is
 * not JSON; a template that cannot be read is drawn from its images alone (DEFAULT_SYSTEM). Whether each role
 * pictures photos or illustrations is not left to that one guess (QA-FINAL-2 W4): two short readings of just that run
 * beside it and the majority of the three is kept, then stored with every slide of the post.
 */
export async function readTemplateSystem(set: DesignSet, ask: (messages: ChatMessage[]) => Promise<string>): Promise<TemplateSystem> {
  const roles = set.templates.map((item) => item.role)
  const images = set.templates.map((item) => ({ type: 'image_url' as const, image_url: { url: item.dataUrl } }))
  const messages: ChatMessage[] = [{ role: 'user', content: [{ type: 'text', text: readPrompt(roles) }, ...images] }]
  const voteMessages: ChatMessage[] = [{ role: 'user', content: [{ type: 'text', text: imageryPrompt(roles) }, ...images] }]
  const vote = async (): Promise<Partial<Imagery>> => {
    try {
      return parseImageryVote(readJson(await ask(voteMessages)))
    } catch (error) {
      console.error('[template] jenis gambar gagal dibaca:', describeError(error))
      return {}
    }
  }
  const read = async (): Promise<TemplateSystem> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const system = parseTemplateSystem(readJson(await ask(messages)))
        if (system) return system
      } catch (error) {
        console.error('[template] sistem desain gagal dibaca:', describeError(error))
      }
    }
    return DEFAULT_SYSTEM
  }
  const [system, ...votes] = await Promise.all([read(), vote(), vote()])
  // A one-image template has only its cover's kind; the reading's guesses for the other roles are no vote.
  const own: Partial<Imagery> = system === DEFAULT_SYSTEM ? {} : roles.includes('single') ? { cover: system.imagery.cover } : system.imagery
  return { ...system, imagery: majorityImagery([own, ...votes], system.imagery) }
}
