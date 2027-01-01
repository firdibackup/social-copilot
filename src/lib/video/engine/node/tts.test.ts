import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

const waits = vi.hoisted(() => [] as number[])
vi.mock('../../pause', () => ({ pause: async (ms: number) => void waits.push(ms) }))
const { tts } = await import('./tts')

const dir = mkdtempSync(join(tmpdir(), 'tts-test-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => { waits.length = 0 })

/** A stand-in for Python that notes every call and ends with `code`. */
function python(name: string, code: number, last: string): { path: string; calls: () => number } {
  const path = join(dir, name)
  const log = `${path}.log`
  writeFileSync(log, '')
  writeFileSync(path, `#!/bin/sh\ncat > /dev/null\necho x >> '${log}'\necho '${last}' >&2\nexit ${code}\n`)
  chmodSync(path, 0o755)
  return { path, calls: () => readFileSync(log, 'utf8').split('\n').length - 1 }
}

it('asks a voice service that is gone again for a minute, and says why it failed', async () => {
  const fake = python('gone', 1, 'WSServerHandshakeError: 503')
  await expect(tts('Halo', 'Ardi', 0, { python: fake.path })).rejects.toThrow('tts_unavailable: WSServerHandshakeError: 503')
  expect(fake.calls()).toBe(6)
  expect(waits.reduce((sum, ms) => sum + ms, 0)).toBe(60_000)
})

it('does not ask again when edge-tts is not installed', async () => {
  const fake = python('missing', 3, '')
  await expect(tts('Halo', 'Ardi', 0, { python: fake.path })).rejects.toThrow('tts_missing')
  expect(fake.calls()).toBe(1)
  expect(waits).toEqual([])
})
