/** A small, deterministic generation fingerprint; excludes captions and signed media URLs. */
export interface ContentRevisionRow {
  id: string
  updated_at: string
  post_slides: { id: string; status: string; updated_at: string }[]
  content_jobs: { kind: string; status: string } | { kind: string; status: string }[] | null
  slide_edit_jobs: SlideEditRow[]
}

/** A revision of a slide; `asset_id` is null for Pisah ajaib, which the editor waits for itself. */
export interface SlideEditRow { id: string; asset_id: string | null; status: string }

const isActive = (status: string) => status === 'pending' || status === 'running'

/** How many slides are being revised. */
export const activeEdits = (rows: SlideEditRow[] | undefined) =>
  (rows ?? []).filter((row) => row.asset_id !== null && isActive(row.status)).length

export function contentRevision(row: ContentRevisionRow): string {
  const job = Array.isArray(row.content_jobs) ? row.content_jobs[0] : row.content_jobs
  return JSON.stringify([
    row.updated_at,
    job ? [job.kind, job.status] : null,
    row.post_slides.map((slide) => [slide.id, slide.status, slide.updated_at]).sort((a, b) => a[0].localeCompare(b[0])),
    // Waiting or running looks the same in the editor, so the step between them is no reason to render again.
    row.slide_edit_jobs.filter((edit) => edit.asset_id !== null)
      .map((edit) => [edit.id, isActive(edit.status) ? 'active' : edit.status]).sort((a, b) => a[0].localeCompare(b[0])),
  ])
}
