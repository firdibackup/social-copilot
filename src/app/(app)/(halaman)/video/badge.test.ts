import { describe, expect, it } from 'vitest'
import type { VideoJob, VideoProjectSummary } from '@/lib/video/options'
import { videoBadge } from './badge'

const job = (status: VideoJob['status']) => ({ status }) as VideoJob
const post = (status: 'draft' | 'scheduled' | 'published' | 'failed') => ({ id: 'p', status, scheduledAt: null })
const badge = (values: Partial<VideoProjectSummary>) => videoBadge({ job: null, post: null, file: 'none', toApprove: false, ...values })

describe('videoBadge', () => {
  it('says nothing about a video without a file, a job or a post', () => expect(badge({})).toBeNull())
  it('puts work under way and a failure before everything else', () => {
    expect(badge({ job: job('pending'), post: post('scheduled'), file: 'ready' })).toBe('making')
    expect(badge({ job: job('failed'), post: post('scheduled'), file: 'ready' })).toBe('failed')
  })
  it('asks for approval of a script, unless another one is being written', () => {
    expect(badge({ job: job('ready'), toApprove: true })).toBe('approve')
    expect(badge({ job: job('running'), toApprove: true })).toBe('making')
  })
  it('shows the post before the file, but not a draft', () => {
    expect(badge({ post: post('scheduled'), file: 'stale' })).toBe('scheduled')
    expect(badge({ post: post('failed'), file: 'ready' })).toBe('postFailed')
    expect(badge({ post: post('draft'), file: 'ready' })).toBe('ready')
  })
  it('asks for a new file when the video changed after it was published', () => {
    expect(badge({ post: post('published'), file: 'ready' })).toBe('published')
    expect(badge({ post: post('published'), file: 'stale' })).toBe('stale')
  })
})
