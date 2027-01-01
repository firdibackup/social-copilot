/**
 * Draws a layer's shader on the server, through the small program of `scripts/video-fx`. `drawFrame` is synchronous,
 * so this waits for the answer with the thread held, for at most `ANSWER_MS`: a helper that hangs ends the render, it
 * never freezes the worker.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { closeSync, constants, openSync, readSync, rmSync, ftruncateSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import type { Canvas } from '@napi-rs/canvas'
import type { Shader } from '../fx/shader'
import type { Scratch } from '../sources'
import { MediaError, toolEnv } from './media'

export const fxPath = () => process.env.VIDEO_FX_PATH || 'video-fx'
/** The first drawing of an effect also builds it, which takes seconds on a busy server. */
const ANSWER_MS = 30_000
const pause = new Int32Array(new SharedArrayBuffer(4))

/** `maxPixels`: the largest picture it will be given. */
export function openFx(workDir: string, maxPixels: number) {
  let helper: { child: ChildProcess; commands: number; replies: number; pixels: number } | undefined
  const programs = new Map<string, number>()
  const names = ['fx-commands', 'fx-replies', 'fx-pixels'].map((name) => join(workDir, name))
  const failed = (why: string) => new MediaError('ffmpeg_failed', `effects: ${why}`)

  /** Goes on until `size` bytes are through; the pipes never block, so the time can be watched. */
  function through(size: number, step: (done: number) => number) {
    const until = Date.now() + ANSWER_MS
    for (let done = 0; done < size;) {
      try {
        done += step(done)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw failed(String(error))
        if (Date.now() > until) throw failed('no answer')
        Atomics.wait(pause, 0, 0, 1)
      }
    }
  }
  const send = (data: Buffer) => through(data.length, (done) => writeSync(helper!.commands, data, done))
  function answer() {
    const take = (size: number) => {
      const buffer = Buffer.alloc(size)
      through(size, (done) => readSync(helper!.replies, buffer, done, size - done, null))
      return buffer
    }
    const size = take(4).readUInt32LE()
    if (size) throw failed(take(Math.min(size, 4096)).toString())
  }
  const words = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer)

  function start() {
    const [commands, replies, pixels] = names
    execFileSync('mkfifo', ['-m', '600', commands, replies], { env: toolEnv() })
    // Open for reading and writing, so opening never waits for the other side.
    const pipe = (name: string) => openSync(name, constants.O_RDWR | constants.O_NONBLOCK)
    const file = openSync(pixels, 'w+', 0o600)
    ftruncateSync(file, maxPixels * 8)
    const ends = { commands: pipe(commands), replies: pipe(replies), pixels: file }
    const child = spawn(fxPath(), [commands, replies, pixels, String(maxPixels * 8)], {
      stdio: ['ignore', 'ignore', 'ignore'],
      env: { ...toolEnv(), LP_NUM_THREADS: process.env.VIDEO_FX_THREADS || '2', MESA_SHADER_CACHE_DISABLE: 'true' },
    })
    child.on('error', () => {})
    helper = { child, ...ends }
    if (!child.pid) throw failed(`${fxPath()} is not installed`)
    answer()
  }

  return {
    shade(input: Scratch, shader: Shader, target: Scratch): boolean {
      if (!helper) start()
      let program = programs.get(shader.key)
      if (program === undefined) {
        const text = Buffer.from(shader.text)
        send(Buffer.concat([words(0x50, text.length), text]))
        answer()
        programs.set(shader.key, program = programs.size)
      }
      const source = (input.canvas as unknown as Canvas).data()
      writeSync(helper!.pixels, source, 0, source.length, 0)
      const values = Float32Array.from(shader.values)
      send(Buffer.concat([words(0x44, program, input.width, input.height, target.width, target.height, shader.mips ? 1 : 0, values.length), Buffer.from(values.buffer)]))
      answer()
      const drawn = (target.canvas as unknown as Canvas).data()
      readSync(helper!.pixels, drawn, 0, drawn.length, source.length)
      return true
    },
    close() {
      if (helper) {
        helper.child.kill('SIGKILL')
        for (const end of [helper.commands, helper.replies, helper.pixels]) closeSync(end)
      }
      helper = undefined
      for (const name of names) rmSync(name, { force: true })
    },
  }
}
