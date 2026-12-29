import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RESOLVER_RULES } from './rules.mjs'

/** One answer from Chrome is at most this long; more is a page gone wrong. */
const ANSWER_MAX = 32 * 1024 * 1024
const CALL_MS = 10_000

/**
 * Google Chrome with its own sandbox on, driven through a pipe: there is no debugging port that another program on the
 * machine could take over. The profile is new every time and is thrown away.
 * `onGone`: it was closed, or stopped by itself.
 */
export async function openChrome(onGone) {
  const home = await mkdtemp(join(tmpdir(), 'chrome-'))
  const child = spawn(process.env.CHROME_PATH || '/opt/google/chrome/chrome', [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-breakpad',
    '--disable-dev-shm-usage', '--mute-audio', '--window-size=1280,900', '--blink-settings=imagesEnabled=false',
    '--webrtc-ip-handling-policy=disable_non_proxied_udp', `--host-resolver-rules=${RESOLVER_RULES}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' } })
  const [, , , input, output] = child.stdio
  const calls = new Map()
  const listeners = new Set()
  let next = 0
  let gone = false
  const end = () => {
    if (gone) return
    gone = true
    onGone()
    for (const { reject } of calls.values()) reject(new Error('Chrome berhenti'))
    calls.clear()
    child.kill('SIGKILL')
    rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
  child.once('exit', end)
  child.once('error', end)
  input.on('error', end)
  output.on('error', end)

  let parts = []
  let size = 0
  output.on('data', (chunk) => {
    for (let from = 0; from < chunk.length;) {
      const stop = chunk.indexOf(0, from)
      const part = chunk.subarray(from, stop < 0 ? undefined : stop)
      parts.push(part)
      size += part.length
      if (size > ANSWER_MAX) return end()
      if (stop < 0) break
      const message = JSON.parse(Buffer.concat(parts).toString())
      parts = []
      size = 0
      from = stop + 1
      const call = calls.get(message.id)
      calls.delete(message.id)
      if (!call) for (const listener of listeners) listener(message)
      else if (message.error) call.reject(new Error(message.error.message))
      else call.resolve(message.result)
    }
  })

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (gone) return reject(new Error('Chrome berhenti'))
    const id = ++next
    const timer = setTimeout(() => { calls.delete(id); reject(new Error(`Chrome tidak menjawab ${method}`)) }, CALL_MS)
    calls.set(id, { resolve: (value) => { clearTimeout(timer); resolve(value) }, reject: (error) => { clearTimeout(timer); reject(error) } })
    input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`)
  })

  /** A page of its own, without anything an earlier one left behind. */
  const withPage = async (work) => {
    const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach: true })
    let listener
    try {
      await send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId })
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      return await work((method, params) => send(method, params, sessionId), (on) => {
        listener = (message) => { if (message.sessionId === sessionId) on(message) }
        listeners.add(listener)
      })
    } finally {
      listeners.delete(listener)
      await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
    }
  }
  try {
    await send('Browser.getVersion')
  } catch (error) { end(); throw error }
  return { withPage, close: end }
}
