import 'server-only'
import { createHash } from 'node:crypto'
import type { Locale } from '@/i18n/locale-config'
import type { AccountScope } from '../auth'
import { db, unwrap } from '../supabase'
import { VideoError } from './error'
import { createVideoAsset, videoMediaByIds } from './media'
import library from './music-library.json'
import { musicTitle, type MusicTrack, type VideoMedia } from './options'
import { inLanguage } from './presets'
import sounds from './sound-library.json'
import { MUSIC_FOLDER, signVideoPaths } from './storage'

/**
 * Free music (CC0) everyone may use, made by scripts/video-music.mjs: the list lies in music-library.json, the files in
 * the video bucket. `calm` marks the tracks a reel made by AI may take.
 */
interface LibraryTrack { id: string; title: string; creator: string; label: string; source: string; calm: boolean; durationMs: number; bytes: number; waveform: number[] }
const TRACKS: readonly LibraryTrack[] = library

/**
 * The songs and sound effects of scripts/video-sounds.mjs, for the editor only: a reel made by AI keeps to TRACKS, so
 * the same project always gets the same song.
 */
const SOUNDS = sounds.map(({ titleEn, ...sound }) => ({ ...sound, name: { id: sound.title, en: titleEn }, creator: '', source: '', license: 'MIT' }))
const shelf = (kind: SoundKind, locale: Locale) => [
  ...(kind === 'music' ? TRACKS.map((track) => ({ ...track, license: 'CC0 1.0', other: '' })) : []),
  ...SOUNDS.filter((sound) => sound.kind === kind).map(({ name, ...sound }) => ({ ...sound, title: inLanguage(name, locale), other: name.id === name.en ? '' : `${name.id} ${name.en}` })),
]
type SoundKind = 'music' | 'sfx'
type Shared = Omit<LibraryTrack, 'label' | 'calm'> & { license: string }

const pathOf = (id: string) => `${MUSIC_FOLDER}${id}.m4a`

export async function listMusic(kind: SoundKind, locale: Locale): Promise<MusicTrack[]> {
  const all = shelf(kind, locale)
  const urls = await signVideoPaths(all.map(({ id }) => pathOf(id)))
  return all.map(({ id, title, creator, label, durationMs, other }) => ({ id, title, creator, label, durationMs, other, previewUrl: urls.get(pathOf(id)) ?? null }))
}

/** The account's row for a track; the file itself is shared. */
async function musicAsset(scope: AccountScope, track: Shared): Promise<string> {
  const storage_path = pathOf(track.id)
  const [known] = unwrap(await db().from('video_assets').select('id').eq('user_id', scope.userId).eq('account_id', scope.accountId)
    .eq('origin', 'music').eq('storage_path', storage_path).limit(1)) as { id: string }[]
  return known?.id ?? createVideoAsset(scope, {
    kind: 'audio', origin: 'music', title: musicTitle(track), license: track.license, sourceUrl: track.source,
    file: {
      kind: 'audio', storage_path, proxy_path: null, poster_path: null, duration_ms: track.durationMs, width: null, height: null,
      size_bytes: track.bytes, has_audio: true, waveform: track.waveform,
    },
  })
}

export async function takeMusic(scope: AccountScope, id: string, locale: Locale): Promise<VideoMedia> {
  const track = [...shelf('music', locale), ...shelf('sfx', locale)].find((one) => one.id === id)
  if (!track) throw new VideoError('asset_missing')
  const [media] = await videoMediaByIds(scope.userId, [await musicAsset(scope, track)])
  if (!media) throw new VideoError('asset_missing')
  return media
}

/** Quiet music for a reel: always the same for one project, another for the next. */
export async function reelMusic(scope: AccountScope, projectId: string): Promise<{ assetId: string; durationMs: number } | null> {
  const calm = TRACKS.filter((track) => track.calm)
  const track = calm[createHash('sha256').update(projectId).digest().readUInt32BE() % calm.length]
  return track ? { assetId: await musicAsset(scope, { ...track, license: 'CC0 1.0' }), durationMs: track.durationMs } : null
}
