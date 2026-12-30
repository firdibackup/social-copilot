/** Draws a layer's shader in the browser, on one hidden WebGL 2 canvas for the whole page. */
import type { Scratch } from '../sources'
import type { Shader } from './shader'

const VERTEX = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  gl_Position = vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, 0.0, 1.0);
}`

interface Program { program: WebGLProgram; tex: WebGLUniformLocation | null; u: WebGLUniformLocation | null }
interface Stage { canvas: HTMLCanvasElement | OffscreenCanvas; gl: WebGL2RenderingContext; programs: Map<string, Program | null>; vertex: WebGLShader }

/** `null`: this browser has no WebGL 2. */
let stage: Stage | null | undefined

function open(): Stage | null {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return null
  const canvas = typeof document === 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }) as WebGL2RenderingContext | null
  if (!gl) return null
  gl.bindVertexArray(gl.createVertexArray())
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const vertex = gl.createShader(gl.VERTEX_SHADER)!
  gl.shaderSource(vertex, VERTEX)
  gl.compileShader(vertex)
  return { canvas, gl, programs: new Map(), vertex }
}

function programOf({ gl, programs, vertex }: Stage, { key, text }: Shader): Program | null {
  const found = programs.get(key)
  if (found !== undefined) return found
  const fragment = gl.createShader(gl.FRAGMENT_SHADER)!
  gl.shaderSource(fragment, text)
  gl.compileShader(fragment)
  const program = gl.createProgram()!
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  const ok = gl.getProgramParameter(program, gl.LINK_STATUS)
  if (!ok && !gl.isContextLost()) console.error('[video] effect', key, gl.getShaderInfoLog(fragment), gl.getProgramInfoLog(program))
  const made = ok ? { program, tex: gl.getUniformLocation(program, 'tex'), u: gl.getUniformLocation(program, 'u') } : null
  programs.set(key, made)
  return made
}

/** Draws `input` through `shader` onto `target`; false without WebGL 2 or with a program it can't run. */
export function shadeInBrowser(input: Scratch, shader: Shader, target: Scratch): boolean {
  // A browser takes the context away when it runs short, and gives a new one to a new canvas.
  if (stage === undefined || stage?.gl.isContextLost()) stage = open()
  if (!stage) return false
  const { canvas, gl } = stage
  const made = programOf(stage, shader)
  if (!made) return false
  // Only ever larger: resizing it for every layer costs more than the drawing.
  if (canvas.width < target.width) canvas.width = target.width
  if (canvas.height < target.height) canvas.height = target.height
  gl.viewport(0, canvas.height - target.height, target.width, target.height)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input.canvas as TexImageSource)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, shader.mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
  if (shader.mips) gl.generateMipmap(gl.TEXTURE_2D)
  gl.useProgram(made.program)
  gl.uniform1i(made.tex, 0)
  gl.uniform4fv(made.u, shader.values)
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  target.ctx.clearRect(0, 0, target.width, target.height)
  target.ctx.drawImage(canvas as CanvasImageSource, 0, 0, target.width, target.height, 0, 0, target.width, target.height)
  return true
}
