import type { VideoProjectSummary } from '@/lib/video/options'

export type VideoBadge = 'making' | 'failed' | 'approve' | 'scheduled' | 'published' | 'postFailed' | 'stale' | 'ready'

/** The one thing to know about a video in the list: work under way or stopped, then its post, then its file. */
export function videoBadge({ job, post, file, toApprove }: Pick<VideoProjectSummary, 'job' | 'post' | 'file' | 'toApprove'>): VideoBadge | null {
  if (job?.status === 'pending' || job?.status === 'running') return 'making'
  if (job?.status === 'failed') return 'failed'
  if (toApprove) return 'approve'
  if (post?.status === 'scheduled' || post?.status === 'publishing') return 'scheduled'
  if (post?.status === 'failed') return 'postFailed'
  // A change after publishing is a new version to make; until then the video is simply out.
  if (post?.status === 'published' && file !== 'stale') return 'published'
  return file === 'none' ? null : file
}
