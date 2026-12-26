import 'server-only'
import { createHash } from 'node:crypto'
import type { AccountScope } from '../auth'
import { db, unwrap } from '../supabase'
import { VideoError } from './error'
import { createVideoAsset, videoMediaByIds } from './media'
import library from './music-library.json'
import type { MusicTrack, VideoMedia } from './options'
import { MUSIC_FOLDER, signVideoPaths } from './storage'

/**
 * Free music (CC0) everyone may use, made by scripts/video-music.mjs: the list lies in music-library.json, the files in
 * the video bucket. `calm` marks the tracks a reel made by AI may take.
 */
interface LibraryTrack { id: string; title: string; creator: string; label: string; source: string; calm: boolean; durationMs: number; bytes: number; waveform: number[] }
const TRACKS: readonly LibraryTrack[] = library

const pathOf = (id: string) => `${MUSIC_FOLDER}${id}.m4a`

export async function listMusic(): Promise<MusicTrack[]> {
  const urls = await signVideoPaths(TRACKS.map(({ id }) => pathOf(id)))
  return TRACKS.map(({ id, title, creator, label, durationMs }) => ({ id, title, creator, label, durationMs, previewUrl: urls.get(pathOf(id)) ?? null }))
}

/** The account's row for a track; the file itself is shared. */
async function musicAsset(scope: AccountScope, track: LibraryTrack): Promise<string> {
  const storage_path = pathOf(track.id)
  const [known] = unwrap(await db().from('video_assets').select('id').eq('user_id', scope.userId).eq('account_id', scope.accountId)
    .eq('origin', 'music').eq('storage_path', storage_path).limit(1)) as { id: string }[]
  return known?.id ?? createVideoAsset(scope, {
    kind: 'audio', origin: 'music', title: `${track.title} · ${track.creator}`, license: 'CC0 1.0', sourceUrl: track.source,
    file: {
      kind: 'audio', storage_path, proxy_path: null, poster_path: null, duration_ms: track.durationMs, width: null, height: null,
      size_bytes: track.bytes, has_audio: true, waveform: track.waveform,
    },
  })
}

export async function takeMusic(scope: AccountScope, id: string): Promise<VideoMedia> {
  const track = TRACKS.find((one) => one.id === id)
  if (!track) throw new VideoError('asset_missing')
  const [media] = await videoMediaByIds(scope.userId, [await musicAsset(scope, track)])
  if (!media) throw new VideoError('asset_missing')
  return media
}

/** Quiet music for a reel: always the same for one project, another for the next. */
export async function reelMusic(scope: AccountScope, projectId: string): Promise<{ assetId: string; durationMs: number } | null> {
  const calm = TRACKS.filter((track) => track.calm)
  const track = calm[createHash('sha256').update(projectId).digest().readUInt32BE() % calm.length]
  return track ? { assetId: await musicAsset(scope, track), durationMs: track.durationMs } : null
}
