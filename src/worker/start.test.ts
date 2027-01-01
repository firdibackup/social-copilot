import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

/**
 * The workers run on plain Node with `react-server`, where Next's navigation (redirect, notFound: `lib/auth.ts`) can't be
 * loaded: one such import anywhere below and the worker stops at once, with posts, pictures and videos waiting. The build
 * and the other tests don't notice (28 Dec 2026), so everything a worker imports is loaded here the way it runs.
 */
it.each(['index', 'video', 'konten-uji'])('worker %s loads outside Next', async (name) => {
  const files = [...readFileSync(`src/worker/${name}.ts`, 'utf8').matchAll(/^(?:import|\}) .*?from '([^']+)'/gm)]
    .map(([, from]) => from.replace(/^@\//, './src/').replace(/^\.\.\//, './src/').replace(/^\.\/(?!src\/)/, './src/worker/'))
  expect(files.length).toBeGreaterThan(3)
  const script = `Promise.all(${JSON.stringify(files)}.map((file) => import(file.startsWith('.') ? file + '.ts' : file))).then(() => { console.log('loaded'); process.exit(0) })`
  const { stdout } = await promisify(execFile)(process.execPath, ['--conditions=react-server', '--import', 'tsx', '-e', script])
  expect(stdout).toContain('loaded')
}, 60_000)
