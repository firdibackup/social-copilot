/** One sound effect or background in stock-library.json, made by scripts/video-stock.mts. */
export interface StockEntry {
  id: string
  kind: 'audio' | 'video'
  group: string
  title: { id: string; en: string }
  durationMs: number
  width: number | null
  height: number | null
  bytes: number
  waveform: number[] | null
}

/** Where its files lie in the video bucket: under library/, which no clean-up touches and no one's room counts. */
export function stockFiles({ id, kind }: Pick<StockEntry, 'id' | 'kind'>): { file: string; proxy: string | null; poster: string | null } {
  return kind === 'audio'
    ? { file: `library/sfx/${id}.m4a`, proxy: null, poster: null }
    : { file: `library/bg/${id}.mp4`, proxy: `library/bg/${id}-proxy.mp4`, poster: `library/bg/${id}-poster.jpg` }
}
