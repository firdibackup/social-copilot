import { spawn } from 'node:child_process'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_BYTES } from './rules.mjs'

const FILM_MS = 45_000

/** The words with which TikTok turns this machine away, not just one video. */
const REFUSED = /HTTP Error (?:403|429)|too many requests|not a bot|IP address is blocked/i

/**
 * Fetches one video with yt-dlp, here and not in the video process: whatever a stranger's page or file does to it, there
 * are no keys and no customer files in reach. Hands the file to `work`, then throws it away.
 */
export async function withFilm(user, id, work) {
  const dir = await mkdtemp(join(tmpdir(), 'film-'))
  try {
    const said = await new Promise((resolve, reject) => {
      const child = spawn(process.env.YTDLP_PATH || '/opt/carousely-tiktok/yt-dlp', [
        '--ignore-config', '--no-plugin-dirs', '--no-cache-dir', '--no-cookies', '--no-playlist', '--use-extractors', 'TikTok', '--no-warnings', '--no-progress', '--quiet',
        '--socket-timeout', '15', '--retries', '1', '--match-filters', '!is_live & duration<=?600', '--max-filesize', String(MAX_BYTES),
        // Sound and picture in one file, so nothing has to be put together here; a photo post has none and fails.
        '--format', 'b', '--format-sort', 'res:720,vcodec:h264', '--paths', dir, '--output', 'film.%(ext)s', '--', `https://www.tiktok.com/@${user}/video/${id}`,
      ], { stdio: ['ignore', 'ignore', 'pipe'], env: { HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, detached: true })
      let tail = ''
      // yt-dlp unpacks itself and runs as a child of its own: the whole group goes.
      const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL') } catch { /* already over */ } }, FILM_MS)
      child.stderr.on('data', (chunk) => { tail = (tail + chunk).slice(-2000) })
      child.once('error', (error) => { clearTimeout(timer); reject(error) })
      child.once('close', () => { clearTimeout(timer); resolve(tail) })
    })
    const name = (await readdir(dir)).find((file) => /^film\.(?:mp4|webm|mov)$/.test(file))
    const path = name && join(dir, name)
    const bytes = path ? (await stat(path)).size : 0
    if (!bytes || bytes > MAX_BYTES) return { status: REFUSED.test(said) ? 'ditolak' : 'gagal' }
    await work(path, bytes)
    return { status: 'ok' }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
