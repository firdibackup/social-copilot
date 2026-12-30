/**
 * Puts together the one small GLSL program a layer needs: its effects, colours, key, mask and wipe, and nothing it
 * does not use. The same text runs in the browser (WebGL 2) and on the server (Mesa), so both draw the same picture.
 * The layer is a texture with premultiplied alpha whose first row is the top one.
 *
 * The order of the steps, the blurs and the first ten wipes follow CanCut 0.5.2 (MIT, see LICENSE-CANCUT.txt).
 */
import { MASK_SHAPES, type Adjust, type Effects, type FxUse } from '../../doc'
import { FX_LABELS, type FxKind } from './catalogue'
import { DISTORT, HELPERS, PARTS, STYLE, WIPE } from './pieces'

export interface Shader {
  /** Programs with the same key have the same text. */
  key: string
  text: string
  /** Four numbers for every `vec4` of `u`. */
  values: number[]
  /** The size of the picture it draws, as a share of the size of the one it reads: blurs need no more than half. */
  scale: number
  /** It reads smaller copies of the picture too. */
  mips: boolean
}

export interface Wipe {
  /** 1–38, the numbers of CanCut's shader. */
  shape: number
  /** How far it is, 0–1. */
  k: number
}

/** The most effects one layer has: four of its own and one of the transition it is in. */
export const MAX_SLOTS = 5
const KINDS = Object.keys(FX_LABELS) as FxKind[]
const numberOf = (kind: FxKind) => KINDS.indexOf(kind) + 1

const NAMES = ['LAYER', 'FX0', 'FX1', 'FX2', 'FX3', 'FX4', 'TONE0', 'TONE1', 'TONE2', 'TONE3', 'TONE4', 'LAMP0', 'LAMP1', 'KEY0', 'KEY1', 'MASK0', 'MASK1', 'WIPE0']

const HEAD = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 result;
uniform sampler2D tex;
uniform vec4 u[${NAMES.length}];
${NAMES.map((name, i) => `#define ${name} u[${i}]`).join('\n')}
const float TAU = 6.2831853;
struct Bit { vec2 d; float id; float on; };
vec2 uv0;
vec2 dq;
float tmod(float a, float b) { return a - b * trunc(a / b); }
vec2 tmod(vec2 a, float b) { return a - b * trunc(a / b); }
vec3 tmod(vec3 a, float b) { return a - b * trunc(a / b); }
vec2 size() { return vec2(LAYER.x, 1.0) * LAYER.y; }
vec4 colourAt(vec2 p) {
  vec4 c = textureLod(tex, p, 0.0);
  return vec4(c.rgb / max(c.a, 0.0001), c.a);
}
// What lies outside the picture is the picture folded back.
vec4 pickAt(vec2 q, float lod) { return textureLod(tex, 1.0 - abs(1.0 - tmod(abs(q), 2.0)), lod); }
vec4 pick(vec2 q) { return pickAt(q, 0.0); }
// A round blur of radius r: few samples, each from a picture small enough to stand for the ones left out.
vec4 disk(vec2 q, float r, int n) {
  vec4 s = vec4(0.0);
  float w = 0.0;
  vec2 k = r / size();
  float lod = log2(max(k.y * LAYER.w * 0.32, 1.0));
  for (int i = 0; i < 16; i++) {
    float d = sqrt((float(i) + 0.5) / 16.0);
    float a = float(i) * 2.3999632;
    float g = exp(-2.2 * d * d);
    s += pickAt(q + vec2(cos(a), sin(a)) * d * k, lod) * g;
    w += g;
  }
  return s / w;
}
`

/** Samples along a line or an arc. `at` is the point of the sample `f` (0–1), `far` the length of the way in pixels. */
const along = (at: string, far: string) => `
vec4 s = vec4(0.0);
float lod = log2(max(${far} / 24.0 * 0.5, 1.0));
for (int i = 0; i < 24; i++) {
  float f = float(i) / 23.0;
  s += pickAt(${at}, lod);
}
return s / 24.0;`

/** The blurs, by effect: the body of `vec4 soft(vec2 q, float a, float t)`. `sz` is in reach. */
const SOFT: Partial<Record<FxKind, string>> = {
  blur: 'return disk(q, pow(a, 1.5) * 0.1, 16);',
  motionBlur: along('q + vec2((f - 0.5) * a * 0.3 / sz.x, 0.0)', 'a * 0.3 / LAYER.y * LAYER.w'),
  vBlur: along('q + vec2(0.0, (f - 0.5) * a * 0.3 / sz.y)', 'a * 0.3 / LAYER.y * LAYER.w'),
  zoomBlur: along('0.5 + (q - 0.5) * (1.0 - f * a * 0.45)', 'length((q - 0.5) * LAYER.zw) * a * 0.45'),
  spinBlur: along('0.5 + rot((q - 0.5) * sz, (f - 0.5) * a * 0.7) / sz', 'length((q - 0.5) * LAYER.zw) * a * 0.7'),
  tiltShift: 'return disk(q, a * 0.05 * smoothstep(0.08, 0.42, abs(q.y - 0.52)), 16);',
  edgeBlur: 'return disk(q, a * 0.06 * smoothstep(0.2, 0.62, length(q - 0.5)), 16);',
  focusPulse: 'return disk(q, a * 0.05 * (0.15 + 0.85 * pow(0.5 + 0.5 * cos(t * 2.4), 2.0)), 16);',
  blurFrame: `if (any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)))) {
  vec4 c = disk(uv0, 0.07, 16);
  return vec4(c.rgb * 0.75, c.a);
}
return pick(q);`,
  oil: 'return paint(q, 0.006 + 0.022 * a);',
  watercolor: 'return paint(q + (vec2(fbm(q * 14.0), fbm(q * 14.0 + 40.0)) - 0.47) * 0.02 * a, 0.01 + 0.022 * a);',
}
/** Blurred all over, so nothing is lost by drawing them at half the size. */
const HALF: readonly FxKind[] = ['blur', 'motionBlur', 'vBlur', 'zoomBlur', 'spinBlur', 'focusPulse', 'oil', 'watercolor']
/** The effects that move red and blue apart, and how far. */
const SPLIT: Partial<Record<FxKind, number>> = { rgbSplit: 0.03, glitch: 0.018, vhs: 0.006 }
/** How wide the lines of the drawn styles are. */
const EDGE: Partial<Record<number, string>> = { 90: '0.0026', 93: '0.003', 96: '0.002', 98: '0.0026', 100: '0.0022', 102: '0.005' }

const FIRST_WIPES: Record<number, string> = {
  1: 'return w.x - (1.0 - e);',
  2: 'return w.y - (1.0 - e);',
  3: 'return k * full - length(v);',
  4: 'return e - w.x;',
  5: 'return e - w.y;',
  6: 'return e * 0.5 - abs(w.x - 0.5);',
  7: 'return e - fract(atan(w.x - 0.5, 0.5 - w.y) / TAU + 1.0);',
  8: 'return (e - fract(w.y * 8.0)) * 0.3;',
  9: 'return e - (w.x + w.y) * 0.5;',
  10: 'return -star(v / max(k * full * 2.7, 0.0001), 1.0) * k * full;',
}

const slot = (i: number, kind: FxKind) => `const int k = ${numberOf(kind)};
float a = FX${i}.y;
float sp = FX${i}.z;
float t = FX${i}.w * sp;`

/** The helpers the text calls, each after the ones it calls itself. */
function helpersFor(text: string): string {
  const done = new Set<string>()
  let code = ''
  const add = (name: string) => {
    if (done.has(name) || !HELPERS[name]) return
    done.add(name)
    HELPERS[name].needs.forEach(add)
    code += HELPERS[name].code.trimStart() + '\n'
  }
  for (const [, name] of text.matchAll(/\b(\w+)\(/g)) add(name)
  return code
}

interface Plan {
  fx: FxKind[]
  parts: (keyof typeof PARTS)[]
  mask: number
  wipe: number
}

function programText({ fx, parts, mask, wipe }: Plan): string {
  const has = (part: keyof typeof PARTS) => parts.includes(part) ? PARTS[part] : ''
  const blur = fx.findIndex((kind) => SOFT[kind])
  const splits = fx.flatMap((kind, i) => SPLIT[kind] ? [`FX${i}.y * ${SPLIT[kind]}`] : [])
  const moved = fx.map((kind, i) => DISTORT[kind] ? `{
${slot(i, kind)}
vec2 g = q * sz;
vec2 v = (q - 0.5) * sz;
float l = length(v);
{${DISTORT[kind]}
}
}
` : '').join('')
  const styled = fx.map((kind, i) => {
    if (!STYLE[kind]) return ''
    const late = numberOf(kind) >= 27
    const width = EDGE[numberOf(kind)]
    return `{
${slot(i, kind)}
${late ? 'c = clamp(c, vec3(0.0), vec3(1.0));' : ''}
float l = luma(c);
${width ? `float ed = edges(dq, ${width});` : ''}
{${STYLE[kind]}
}
${late ? 'c = clamp(c, vec3(0.0), vec3(1.0));' : ''}
}
`
  }).join('')
  const soft = blur < 0
    ? 'vec4 soft(vec2 q) { return pick(q); }'
    : `vec4 soft(vec2 q) {
vec2 sz = size();
float a = FX${blur}.y;
float t = FX${blur}.w * FX${blur}.z;
if (a <= 0.0) return pick(q);
${SOFT[fx[blur]]}
}`
  const wiping = wipe ? `float wiped(vec2 w, vec2 asp, float k) {
vec2 v = (w - 0.5) * asp;
float full = length(asp) * 0.5 + ${wipe > 10 ? '0.02' : '0.01'};
float e = k * 1.02 - 0.01;
float r = k * 1.1 - 0.05;
${(wipe > 10 ? WIPE[wipe] : FIRST_WIPES[wipe]).trimStart()}
}
` : ''
  const body = `${soft}
${wiping}void main() {
vec2 foot = 1.0 / LAYER.zw;
vec2 sz = size();
uv0 = vUv;
vec2 q = vUv;
${moved}dq = q;
vec2 p = 1.0 - abs(1.0 - tmod(abs(q), 2.0));
vec2 t = foot;
${splits.length ? `vec2 o = vec2((${splits.join(' + ')}) / sz.x, 0.0);
vec4 middle = soft(q);
vec4 ahead = soft(q + o);
vec4 behind = soft(q - o);
vec4 cs = vec4(ahead.r, middle.g, behind.b, max(middle.a, max(ahead.a, behind.a)));` : 'vec4 cs = soft(q);'}
float a = cs.a;
vec3 c = cs.rgb / max(cs.a, 0.0001);
${has('denoise')}${has('sharpen')}${has('key') && `\n{${has('key')}\n}`}${has('tone')}${has('lamp')}${has('grain')}${has('vignette')}
${styled && `{
vec2 g = q * sz;
vec2 v = (q - 0.5) * sz;
vec2 halfSize = sz * 0.5;
float px = max(foot.y * sz.y, 0.0008);
float al = a;
${styled}a = al;
}`}
${mask ? `{${has('mask').replace('SHAPE', String(mask))}\n}` : ''}
${wipe ? `{
float k = WIPE0.x;
float d = wiped(vUv, vec2(WIPE0.y, 1.0), k);
${wipe === 27 ? 'c = mix(c, mix(vec3(0.12, 0.03, 0.0), vec3(1.0, 0.55, 0.12), smoothstep(0.035, 0.008, d)), smoothstep(0.05, 0.0, d));' : ''}
${wipe >= 35 ? `float b = max(d, 0.0) / 0.035;
if (b < 3.0 && k < 0.999) {
  c = b < 1.0 ? vec3(1.0, 0.36, 0.42) : b < 2.0 ? vec3(1.0, 0.79, 0.23) : vec3(0.16, 0.71, 0.96);
  a = max(a, step(0.0, d));
}` : ''}
a *= smoothstep(-0.008, 0.008, d);
if (k <= 0.0) a = 0.0;
}` : ''}
result = vec4(clamp(c, vec3(0.0), vec3(1.0)) * a, a);
}
`
  return HEAD + helpersFor(body) + body
}

const texts = new Map<string, string>()

const TONE: readonly (keyof Adjust)[] = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'brightness', 'brilliance', 'hue', 'fade', 'hdr']
const rgb = (hex: string) => [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) || 0) / 255)

/** What an effect does nothing with is left out, so a slider at zero costs nothing. */
export function hasEffects(effects: Effects | undefined): effects is Effects {
  return Boolean(effects && (effects.fx?.some((fx) => fx.amount > 0) || effects.key || effects.mask || effects.lamp || Object.values(effects.adjust ?? {}).some(Boolean)))
}

/**
 * The program of a layer `width`×`height` pixels large, on a video `canvasHeight` pixels tall. `extra` are the effects
 * of the transition it is in, which go first.
 */
export function shaderOf(effects: Effects, width: number, height: number, canvasHeight: number, seconds: number, extra: FxUse[] = [], wipe?: Wipe): Shader {
  const fx = [...extra, ...(effects.fx ?? [])].filter((one) => one.amount > 0).slice(0, MAX_SLOTS)
  const { adjust = {}, key, mask, lamp } = effects
  const n = (name: keyof Adjust) => adjust[name] ?? 0
  const parts: Plan['parts'] = []
  if (n('denoise') > 0) parts.push('denoise')
  if (n('sharpen')) parts.push('sharpen')
  if (key) parts.push('key')
  if (TONE.some(n)) parts.push('tone')
  if (lamp) parts.push('lamp')
  if (n('grain') > 0) parts.push('grain')
  if (n('vignette')) parts.push('vignette')
  if (mask) parts.push('mask')
  const plan: Plan = { fx: fx.map((one) => one.kind), parts, mask: mask ? MASK_SHAPES.indexOf(mask.shape) + 1 : 0, wipe: wipe?.shape ?? 0 }
  const name = `${plan.fx.join(',')}|${parts.join(',')}|${plan.mask}|${plan.wipe}`
  let text = texts.get(name)
  if (!text) texts.set(name, text = programText(plan))
  const values = [
    width / height, height / canvasHeight, width, height,
    ...Array.from({ length: MAX_SLOTS }, (_, i) => fx[i] ? [numberOf(fx[i].kind), fx[i].amount, fx[i].speed, seconds] : [0, 0, 0, 0]).flat(),
    n('exposure'), n('contrast'), n('saturation'), n('temperature'),
    n('tint'), n('highlights'), n('shadows'), n('vignette'),
    n('sharpen'), n('denoise'), 0, n('brightness'),
    n('brilliance'), n('hue'), n('fade'), n('grain'),
    n('hdr'), seconds, 0, 0,
    lamp?.x ?? 0, lamp?.y ?? 0, lamp?.strength ?? 0, lamp?.width ?? 1,
    ...rgb(lamp?.color ?? '#ffffff'), lamp?.dim ?? 0,
    ...rgb(key?.color ?? '#000000'), key?.shadow ?? 0,
    key?.similarity ?? 0, key?.smooth ?? 0, key?.spill ?? 0, 0,
    mask?.x ?? 0, mask?.y ?? 0, mask?.width ?? 1, mask?.height ?? 1,
    ((mask?.rotation ?? 0) * Math.PI) / 180, mask?.feather ?? 0, mask?.invert ? 1 : 0, 0,
    wipe?.k ?? 0, width / height, 0, 0,
  ]
  // Text, a mask or a key would lose its edge at half the size.
  const scale = !parts.length && !wipe && fx.length === 1 && HALF.includes(fx[0].kind) && fx[0].amount > 0.12 ? 0.5 : 1
  return { key: name, text, values, scale, mips: text.indexOf('lod', HEAD.length) > 0 || text.indexOf('disk(', HEAD.length) > 0 }
}
