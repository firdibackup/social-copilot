/*
 * Made from CanCut 0.5.2 (src/shader.wgsl, src/efek.wgsl), MIT License, Copyright (c) 2026 Vexana Digital.
 * The full notice is in LICENSE-CANCUT.txt beside this file.
 */
/** GLSL pieces of every effect and wipe. `shader.ts` puts the ones a layer needs into one small program. */

/** Functions the pieces call, with the functions each needs itself. */
export const HELPERS: Record<string, { needs: string[]; code: string }> = {
  luma: { needs: [], code: `
float luma(vec3 c) {
return dot(c, vec3(0.2126, 0.7152, 0.0722));
}` },
  cbcr: { needs: [], code: `
vec2 cbcr(vec3 c) {
return vec2(dot(c, vec3(-0.1687, -0.3313, 0.5)), dot(c, vec3(0.5, -0.4187, -0.0813)));
}` },
  hash: { needs: [], code: `
float hash(vec2 p) {
vec2 q = fract(p * vec2(0.1031, 0.1030));
q += dot(q, q.yx + 33.33);
return fract((q.x + q.y) * q.x);
}` },
  rot: { needs: [], code: `
vec2 rot(vec2 v, float a) {
float c = cos(a);
float s = sin(a);
return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}` },
  hue: { needs: [], code: `
vec3 hue(float h) {
return clamp(abs(tmod((h * 6.0 + vec3(0.0, 4.0, 2.0)), 6.0) - 3.0) - 1.0, vec3(0.0), vec3(1.0));
}` },
  vnoise: { needs: ['hash'], code: `
float vnoise(vec2 p) {
vec2 i = floor(p);
vec2 f = fract(p);
vec2 w = f * f * (3.0 - 2.0 * f);
return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), w.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), w.x), w.y);
}` },
  fbm: { needs: ['rot', 'vnoise'], code: `
float fbm(vec2 p0) {
vec2 p = p0;
float s = 0.0;
float a = 0.5;
for (int i = 0; i < 4; i++) {
  s += a * vnoise(p);
  p = rot(p, 0.6) * 2.03 + vec2(17.1, 9.2);
  a *= 0.5;
}
return s;
}` },
  glowOver: { needs: [], code: `
vec3 glowOver(vec3 c, vec3 l) {
return 1.0 - (1.0 - c) * (1.0 - clamp(l, vec3(0.0), vec3(1.0)));
}` },
  boxd: { needs: [], code: `
float boxd(vec2 p, vec2 b) {
vec2 e = abs(p) - b;
return length(max(e, vec2(0.0))) + min(max(e.x, e.y), 0.0);
}` },
  shard: { needs: ['hash'], code: `
vec3 shard(vec2 p) {
vec2 b = floor(p);
float d1 = 9.0;
float d2 = 9.0;
vec2 id = vec2(0.0);
for (int j = -1; j <= 1; j++) {
  for (int i = -1; i <= 1; i++) {
    vec2 o = b + vec2(float(i), float(j));
    vec2 c = o + vec2(hash(o + 3.0), hash(o + 71.0));
    float d = distance(p, c);
    if (d < d1) {
      d2 = d1;
      d1 = d;
      id = o;
    } else if (d < d2) {
      d2 = d;
    }
  }
}
return vec3(id, d2 - d1);
}` },
  edges: { needs: ['luma', 'pick', 'size'], code: `
float edges(vec2 q, float w) {
vec2 e = vec2(w) / size();
float gx = luma(pick(q + vec2(e.x, 0.0)).rgb) - luma(pick(q - vec2(e.x, 0.0)).rgb);
float gy = luma(pick(q + vec2(0.0, e.y)).rgb) - luma(pick(q - vec2(0.0, e.y)).rgb);
return clamp(length(vec2(gx, gy)) * 4.0, 0.0, 1.0);
}` },
  paint: { needs: ['pick', 'size'], code: `
vec4 paint(vec2 q, float r) {
vec2 k = r / size() / 3.0;
vec4 best = vec4(0.0);
float low = 1e9;
for (int n = 0; n < 4; n++) {
  vec2 s = vec2(float(n & 1) * 2.0 - 1.0, float(n >> 1) * 2.0 - 1.0);
  vec4 m = vec4(0.0);
  vec3 v = vec3(0.0);
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      vec4 c = pick(q + vec2(float(i), float(j)) * s * k);
      m += c;
      v += c.rgb * c.rgb;
    }
  }
  m /= 16.0;
  vec3 d = v / 16.0 - m.rgb * m.rgb;
  float t = d.r + d.g + d.b;
  if (t < low) {
    low = t;
    best = m;
  }
}
return best;
}` },
  heart: { needs: [], code: `
float heart(vec2 p0) {
vec2 p = vec2(abs(p0.x), p0.y);
if (p.x + p.y > 1.0) {
  return length(p - vec2(0.25, 0.75)) - 0.35355;
}
float m = 0.5 * max(p.x + p.y, 0.0);
return sqrt(min(dot(p - vec2(0.0, 1.0), p - vec2(0.0, 1.0)), dot(p - m, p - m))) * sign(p.x - p.y);
}` },
  star: { needs: [], code: `
float star(vec2 p0, float r) {
vec2 k1 = vec2(0.809017, -0.587785);
vec2 k2 = vec2(-k1.x, k1.y);
vec2 p = vec2(abs(p0.x), -p0.y);
p -= 2.0 * max(dot(k1, p), 0.0) * k1;
p -= 2.0 * max(dot(k2, p), 0.0) * k2;
p.x = abs(p.x);
p.y -= r;
vec2 ba = 0.45 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}` },
  bit: { needs: ['hash'], code: `
Bit bit(vec2 g, vec2 v, float seed, float dens) {
vec2 w = g - v + seed * 7.7;
vec2 id = floor(w);
vec2 o = vec2(hash(id + seed * 13.0), hash(id + seed * 29.0)) * 0.5 + 0.25;
return Bit(fract(w) - o, hash(id + seed * 41.0), step(1.0 - dens, hash(id + seed * 57.0)));
}` },
  flying: { needs: ['bit', 'boxd', 'heart', 'hue', 'rot', 'star'], code: `
vec4 flying(int k, vec2 g, float t, float a) {
vec4 o = vec4(0.0);
for (int j = 3; j >= 1; j--) {
  float z = float(j);
  float s = 2.6 + z * 1.5;
  vec2 v = vec2(sin(t * 0.7 + z * 2.0) * 0.5, t * (1.0 + 0.3 * z));
  if (k == 78 || k == 81 || k == 83 || k == 86) {
    v.y = -v.y * 0.8;
  }
  if (k == 83) {
    v = vec2(sin(t * 0.4 + z), cos(t * 0.3 + z * 1.7)) * 0.5;
  }
  Bit b = bit(g * s, v, z, 0.3 + 0.65 * a);
  if (b.on < 0.5) {
    continue;
  }
  float sway = t * (1.5 + b.id * 2.0) + b.id * 40.0;
  vec2 p = b.d + vec2(sin(sway) * 0.06, 0.0);
  vec2 r = rot(p, sway);
  float aa = 0.025;
  vec4 c = vec4(0.0);
  switch (k) {
    case 78: {
      c = vec4(mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.8, 0.35), b.id), clamp(0.0016 / dot(p, p), 0.0, 1.0) * (0.55 + 0.45 * sin(sway * 3.0)) * smoothstep(0.24, 0.08, length(p)));
      break;
    }
    case 79: {
      c = vec4(mix(vec3(1.0, 0.62, 0.75), vec3(1.0, 0.86, 0.91), b.id), smoothstep(aa, -aa, length(r * vec2(1.0, 1.9 + sin(sway * 0.7))) - 0.13));
      break;
    }
    case 80: {
      float e = max(length(r - vec2(0.0, 0.08)), length(r + vec2(0.0, 0.08))) - 0.16;
      float vein = smoothstep(0.012, 0.0, abs(r.x)) * 0.25;
      c = vec4(mix(vec3(0.82, 0.3, 0.08), vec3(0.95, 0.68, 0.16), b.id) * (1.0 - vein), smoothstep(aa, -aa, max(e, -9.0) - 0.0));
      break;
    }
    case 81: {
      float q = length(p);
      float rad = 0.09 + 0.09 * b.id;
      c = vec4(0.82, 0.94, 1.0, smoothstep(0.022, 0.0, abs(q - rad)) * 0.75 + smoothstep(0.035, 0.0, length(p + rad * 0.45)) * 0.9 + smoothstep(rad, rad - 0.02, q) * 0.1);
      break;
    }
    case 83: {
      c = vec4(0.85, 1.0, 0.45, clamp(0.0011 / dot(p, p), 0.0, 1.0) * pow(0.5 + 0.5 * sin(sway * 0.9), 2.0) * smoothstep(0.24, 0.05, length(p)));
      break;
    }
    case 85: {
      c = vec4(hue(b.id), smoothstep(aa, -aa, boxd(vec2(r.x, r.y * (1.2 + cos(sway * 2.0))), vec2(0.045, 0.085))));
      break;
    }
    case 86: {
      vec2 q = rot(p, sin(sway) * 0.4) / (0.17 + 0.1 * b.id);
      c = vec4(mix(vec3(1.0, 0.16, 0.36), vec3(1.0, 0.5, 0.66), b.id), smoothstep(0.07, -0.07, heart(vec2(q.x, 0.5 - q.y))));
      break;
    }
    default: {
      c = vec4(1.0, 0.83, 0.3, smoothstep(0.1, -0.1, star(r / 0.13, 1.0)));
      break;
    }
  }
  float fade = c.a * (1.12 - 0.14 * z);
  o = vec4(mix(o.rgb, c.rgb, clamp(fade, 0.0, 1.0)), 1.0 - (1.0 - o.a) * (1.0 - clamp(fade, 0.0, 1.0)));
}
return o;
}` },
  ramp5: { needs: [], code: `
vec3 ramp5(float l, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e) {
float x = clamp(l, 0.0, 1.0) * 4.0;
return mix(mix(mix(mix(a, b, clamp(x, 0.0, 1.0)), c, clamp(x - 1.0, 0.0, 1.0)), d, clamp(x - 2.0, 0.0, 1.0)), e, clamp(x - 3.0, 0.0, 1.0));
}` },
}

/** Moves the point `q` the picture is read at. In reach: a (amount), t (seconds times speed), sp (speed), sz, g, v, l. */
export const DISTORT: Record<string, string> = {
  glitch: `
float stepAt = floor(t * 12.0);
float row = floor(q.y * 18.0 + hash(vec2(stepAt, 3.0)) * 5.0);
if (hash(vec2(row, stepAt)) > 1.0 - a * 0.55) {
  q.x += (hash(vec2(stepAt, row + 7.0)) - 0.5) * 0.35 * a;
}`,
  mosaic: `
vec2 cell = (0.004 + a * a * 0.12) / sz;
q = (floor(q / cell) + 0.5) * cell;`,
  vhs: `
q.x += (hash(vec2(floor(q.y * 240.0), floor(t * 24.0))) - 0.5) * 0.008 * a + sin(q.y * 9.0 + t * 3.0) * 0.004 * a;`,
  shake: `
q = (q - 0.5) * (1.0 - a * 0.08) + 0.5;
q += vec2(sin(t * 31.0) + sin(t * 17.3), cos(t * 37.0) + sin(t * 23.1)) * a * 0.02;`,
  zoomPulse: `
q = (q - 0.5) / (1.0 + exp(-fract(t * 2.0) * 4.0) * a * 0.35) + 0.5;`,
  mirror: `
float m = (sp < 0.0 ? -sp : 1.0);
q.x = mix(q.x, 0.5 - abs(q.x - 0.5), m);
if (a > 0.66) {
  q.y = mix(q.y, 0.5 - abs(q.y - 0.5), m);
}`,
  kaleido: `
float m = (sp < 0.0 ? -sp : 1.0);
float n = floor(3.0 + a * 6.0);
vec2 v = (q - 0.5) * sz;
float w = TAU / n;
float g = abs(tmod((atan(v.y, v.x) + max(t, 0.0) * 0.3 + TAU), w) - w * 0.5);
q = mix(q, 0.5 + vec2(cos(g), sin(g)) * length(v) / sz, m);`,
  wave: `
q += vec2(sin(q.y * 22.0 + t * 4.0), cos(q.x * 18.0 + t * 3.2)) * a * 0.03;`,
  fisheye: `
vec2 c = q - 0.5;
q = 0.5 + c * mix(1.0, 0.35 + dot(c, c) * 1.5, a);`,
  super8: `
q += (vec2(hash(vec2(floor(t * 14.0), 1.0)), hash(vec2(floor(t * 14.0), 2.0))) - 0.5) * 0.012 * a;`,
  curvedTv: `
vec2 c = q - 0.5;
q = 0.5 + c * (1.0 + dot(c, c) * a * 0.55);`,
  swing: `
q = vec2(0.5, 0.0) + rot((q - vec2(0.5, 0.0)) * sz, sin(t * 2.6) * a * 0.22) * (1.0 - 0.14 * a) / sz;`,
  jump: `
q = (q - 0.5) * (1.0 - 0.1 * a) + 0.5;
q.y += (abs(sin(t * 4.2)) - 0.5) * a * 0.16;`,
  roll: `
q = 0.5 + rot(v, sin(t * 3.4) * a * 0.2) * (1.0 - 0.18 * a) / sz;`,
  heartbeat: `
float p = fract(t * 1.1);
float b = 0.26 * exp(-pow((p - 0.12) / 0.06, 2.0)) + 0.16 * exp(-pow((p - 0.34) / 0.06, 2.0));
q = (q - 0.5) / (1.0 + a * b + 0.03 * a) + 0.5;`,
  pushIn: `
q = (q - 0.5) / (1.0 + a * 0.7 * (1.0 - exp(-t * 0.3))) + 0.5;`,
  slowSpin: `
q = 0.5 + rot(v, t * a * 0.5) * (1.0 - 0.25 * a) / sz;`,
  handheld: `
vec2 d = vec2(vnoise(vec2(t * 1.3, 1.0)), vnoise(vec2(t * 1.1, 7.0))) - 0.5;
q = 0.5 + rot(v, (vnoise(vec2(t * 0.9, 13.0)) - 0.5) * a * 0.09) * (1.0 - 0.09 * a) / sz + d * a * 0.08;`,
  swirl: `
q = 0.5 + rot(v, a * 4.5 * (0.85 + 0.15 * sin(t * 1.5)) * pow(smoothstep(0.62, 0.0, l), 1.5)) / sz;`,
  ripple: `
q += v / max(l, 0.001) / sz * sin(l * 48.0 - t * 8.0) * a * 0.02 * smoothstep(0.0, 0.08, l);`,
  bulge: `
float r = min(l / 0.48, 1.0);
q = 0.5 + v * mix(1.0, 0.3 + 0.7 * r * r, a) / sz;`,
  pinch: `
float r = max(1.0 - l / 0.6, 0.0);
q = 0.5 + v * (1.0 + a * 1.6 * r * r) / sz;`,
  glass: `
vec2 c = floor(g * 330.0);
q += (vec2(hash(c), hash(c + 91.0)) - 0.5) * a * 0.045 / sz;`,
  shatter: `
vec3 s = shard(g * 5.0 + 40.0);
q += (vec2(hash(s.xy + 5.0), hash(s.xy + 17.0)) - 0.5) * a * 0.16 / sz;`,
  heat: `
vec2 w = g * vec2(8.0, 6.0) + vec2(0.0, t * 1.8);
q += (vec2(fbm(w), fbm(w + 31.0)) - 0.47) * a * 0.06 / sz;`,
  glassBlocks: `
float c = 0.11;
q -= (fract(g / c) - 0.5) * c * a * 1.5 / sz;`,
  underwater: `
q += vec2(sin(g.y * 16.0 + t * 2.0) + 0.6 * sin(g.y * 31.0 - t * 2.7), cos(g.x * 14.0 + t * 1.7)) * a * 0.009 / sz;`,
  tunnel: `
float r = max(abs(q.x - 0.5), abs(q.y - 0.5)) * 2.0;
float s = fract(log2(max(r, 0.0001)) * (0.5 + a) - t * 0.4);
q = 0.5 + (q - 0.5) / max(r, 0.0001) * exp2(s - 1.0);`,
  tinyPlanet: `
float an = abs(fract(atan(v.y, v.x) / TAU + 0.75 + t * 0.02) * 2.0 - 1.0);
q = vec2(an, clamp(1.0 - pow(l * (1.9 - 0.7 * a), 0.8), 0.0, 1.0));`,
  split2: `
if (sz.x >= sz.y) {
  q.x = fract(q.x * 2.0) * 0.5 + 0.25;
} else {
  q.y = fract(q.y * 2.0) * 0.5 + 0.25;
}`,
  split3: `
if (sz.x >= sz.y) {
  q.x = (fract(q.x * 3.0) + 1.0) / 3.0;
} else {
  q.y = (fract(q.y * 3.0) + 1.0) / 3.0;
}`,
  split4: `
q = fract(q * 2.0);`,
  split9: `
q = fract(q * 3.0);`,
  popArt: `
q = fract(q * 2.0);`,
  reflection: `
float y = 0.6;
if (q.y > y) {
  float d = q.y - y;
  q.y = y - d * 1.35;
  q.x += sin(d * 160.0 - t * 5.0) * 0.012 * a * smoothstep(0.0, 0.1, d);
}`,
  blurFrame: `
q = (q - 0.5) / (1.0 - 0.45 * a) + 0.5;`,
  game8: `
vec2 c = (0.006 + 0.016 * a) / sz;
q = (floor(q / c) + 0.5) * c;`,
  hologram: `
q.x += (hash(vec2(floor(q.y * 90.0), floor(t * 10.0))) - 0.5) * 0.012 * a * step(0.8, hash(vec2(floor(q.y * 12.0), floor(t * 7.0))));`,
  brokenBlocks: `
vec2 id = floor(g / vec2(0.13, 0.055));
float s = floor(t * 7.0);
if (hash(id + s * 7.3) > 1.0 - a * 0.42) {
  q += (vec2(hash(id + s), hash(id + s + 40.0)) - 0.5) * vec2(0.34, 0.1) * a;
}`,
}

/** Changes the colour `c` and the opacity `al`. */
export const STYLE: Record<string, string> = {
  glow: `
vec3 b = disk(q, 0.02 + a * 0.05, 32).rgb;
vec3 e = max(b - 0.35, vec3(0.0)) * a * 1.6;
c = 1.0 - (1.0 - c) * (1.0 - clamp(e, vec3(0.0), vec3(1.0)));`,
  grain: `
c += (hash(floor(g * 620.0) + floor(t * 24.0) * 17.0) - 0.5) * a * 0.4;`,
  oldFilm: `
float f = floor(t * 14.0);
float l = luma(c) * (0.9 + 0.16 * hash(vec2(f, 1.0)));
vec3 o = l * vec3(1.08, 0.94, 0.74) + 0.03;
float lineAt = hash(vec2(f, 5.0));
if (abs(q.x - lineAt) < 0.0012 && hash(vec2(f, 9.0)) > 0.4) {
  o += 0.25;
}
if (hash(floor(g * 60.0) + f * 3.0) > 0.9985) {
  o *= 0.2;
}
o += (hash(floor(g * 420.0) + f * 11.0) - 0.5) * 0.14;
o *= 1.0 - 0.55 * smoothstep(0.35, 0.78, length(q - 0.5));
c = mix(c, o, a);`,
  vhs: `
c = mix(c, vec3(luma(c)), 0.25 * a);
c *= 1.0 - 0.22 * a * step(0.5, fract(g.y * 240.0));
c += (hash(floor(g * vec2(120.0, 480.0)) + floor(t * 24.0) * 7.0) - 0.5) * 0.14 * a;
float band = fract(q.y - t * 0.25);
c += smoothstep(0.03, 0.0, abs(band - 0.5)) * 0.12 * a;`,
  flash: `
float f = a;
if (sp > 0.0) {
  f *= pow(0.5 + 0.5 * cos(t * TAU), 8.0);
}
c = mix(c, vec3(1.0), clamp(f, 0.0, 1.0));`,
  halftone: `
float cell = 0.006 + 0.014 * a;
vec2 r = rot(g, 0.785);
float d = length((fract(r / cell) - 0.5));
float ink = smoothstep(0.06, -0.06, d - sqrt(1.0 - clamp(luma(c), 0.0, 1.0)) * 0.72);
c = mix(vec3(0.98, 0.96, 0.9), mix(c, c * 0.45, 0.6), ink);`,
  neon: `
vec2 e = vec2(0.0022) / sz;
float gx = luma(pick(q + vec2(e.x, 0.0)).rgb) - luma(pick(q - vec2(e.x, 0.0)).rgb);
float gy = luma(pick(q + vec2(0.0, e.y)).rgb) - luma(pick(q - vec2(0.0, e.y)).rgb);
float s = clamp(length(vec2(gx, gy)) * 4.0, 0.0, 1.0);
c = mix(c, c * 0.12 + hue(fract(q.x * 0.6 + q.y * 0.4 + t * 0.1)) * s * 1.3, a);`,
  invert: `
c = mix(c, 1.0 - c, a);`,
  posterize: `
float n = mix(14.0, 2.0, sqrt(a));
c = floor(c * n + 0.5) / n;`,
  lightLeak: `
vec2 p1 = vec2(0.1 + 0.25 * sin(t * 0.7), 0.3 + 0.3 * cos(t * 0.5));
vec2 p2 = vec2(0.95 + 0.15 * sin(t * 0.4 + 2.0), 0.7 + 0.2 * sin(t * 0.9));
vec3 l = exp(-dot(q - p1, q - p1) * 6.0) * vec3(1.0, 0.42, 0.12) + exp(-dot(q - p2, q - p2) * 9.0) * vec3(1.0, 0.18, 0.35);
c = 1.0 - (1.0 - c) * (1.0 - clamp(l * a, vec3(0.0), vec3(1.0)));`,
  letterbox: `
if (abs(q.y - 0.5) > 0.5 - a * 0.25) {
  c = vec3(0.0);
  al = 1.0;
}`,
  snow: `
float s = 0.0;
for (int j = 1; j <= 4; j++) {
  float z = float(j);
  vec2 w = g * (4.0 + z * 4.0) + vec2(sin(t * 0.6 + z) * 0.6, -t * (1.6 + 0.5 * z));
  vec2 id = floor(w);
  vec2 o = vec2(hash(id + z * 13.0), hash(id + z * 29.0)) * 0.6 + 0.2;
  float on = step(1.0 - 0.75 * a, hash(id + z * 41.0));
  s += on * smoothstep(0.16, 0.04, length(fract(w) - o)) * (1.0 - z * 0.14);
}
c = mix(c, vec3(1.0), clamp(s, 0.0, 0.95));`,
  scanline: `
c *= 1.0 - a * 0.45 * (0.5 + 0.5 * cos(g.y * 360.0 * TAU * 0.5));
c *= 1.0 + a * 0.25 * vec3(cos(g.x * 900.0), cos(g.x * 900.0 + 2.1), cos(g.x * 900.0 + 4.2));
c *= 1.0 + a * 0.2;
c *= 1.0 - a * 0.5 * smoothstep(0.3, 0.75, length(q - 0.5));`,
  sketch: `
float l = luma(c);
float b = luma(disk(q, 0.012, 20).rgb);
float s = clamp(l / max(b, 0.02), 0.0, 1.0);
c = mix(c, vec3(pow(s, 3.0)) * mix(0.75, 1.0, smoothstep(0.0, 0.5, l)), a);`,
  tiltShift: `
c = mix(vec3(l), c, 1.0 + 0.35 * a);`,
  bokeh: `
vec3 s = vec3(0.0);
for (int j = 1; j <= 3; j++) {
  Bit b = bit(g * (1.4 + float(j) * 0.8), vec2(sin(t * 0.2 + float(j)) * 0.3, -t * 0.12), float(j), 0.75);
  float r = 0.13 + 0.1 * b.id;
  float d = length(b.d);
  s += b.on * (smoothstep(r, r - 0.03, d) * 0.45 + smoothstep(0.03, 0.0, abs(d - r + 0.015)) * 0.35) * mix(vec3(1.0, 0.68, 0.32), hue(fract(b.id * 3.0)), 0.35) * (0.6 + 0.4 * sin(t + b.id * 30.0));
}
c = glowOver(c, s * a);`,
  camcorder: `
vec2 e = abs(v) - (halfSize - 0.07);
float w = 0.0028;
float on = 0.0;
if ((abs(e.x) < w && e.y < w && e.y > -0.09) || (abs(e.y) < w && e.x < w && e.x > -0.09)) {
  on = 1.0;
}
if ((abs(v.x) < w * 0.6 && abs(v.y) < 0.03) || (abs(v.y) < w * 0.6 && abs(v.x) < 0.03)) {
  on = 1.0;
}
vec2 bat = vec2(sz.x - 0.155, 0.125);
float bd = boxd(g - bat, vec2(0.032, 0.015));
if (abs(bd) < w || (bd < -0.006 && g.x < bat.x + 0.012) || boxd(g - bat - vec2(0.038, 0.0), vec2(0.003, 0.006)) < 0.0) {
  on = 1.0;
}
c = mix(c, vec3(l), 0.25 * a) * (1.0 - 0.1 * a * step(0.5, fract(g.y * 180.0)));
c = mix(c, vec3(0.96), on * a);
c = mix(c, vec3(0.95, 0.12, 0.12), smoothstep(px, -px, length(g - vec2(0.125, 0.125)) - 0.017) * step(fract(t * 0.8), 0.62) * min(a * 1.6, 1.0));`,
  filmStrip: `
float b = 0.06 + 0.07 * a;
float y = min(g.y, sz.y - g.y);
if (y < b) {
  float x = fract((g.x + t * 0.12) / (b * 0.9)) - 0.5;
  float h = boxd(vec2(x * b * 0.9, y - b * 0.5), vec2(b * 0.2, b * 0.16)) - b * 0.06;
  c = mix(vec3(0.045), vec3(0.93, 0.91, 0.86), smoothstep(px, -px, h));
  al = 1.0;
}`,
  polaroid: `
float m = 0.03 + 0.035 * a;
float d = boxd(g - vec2(sz.x * 0.5, (sz.y - m * 2.4) * 0.5), vec2(sz.x * 0.5 - m, (sz.y - m * 2.4) * 0.5 - m));
c = mix(c * vec3(1.03, 1.0, 0.93) + 0.02, vec3(0.965, 0.955, 0.93) * (0.985 + 0.03 * hash(floor(g * 300.0))), smoothstep(-px, px, d));
if (d > 0.0) {
  al = 1.0;
}`,
  super8: `
float f = floor(t * 14.0);
vec3 o = (mix(vec3(l), c, 0.72) * vec3(1.12, 0.99, 0.76) + vec3(0.05, 0.03, 0.0)) * (0.92 + 0.14 * hash(vec2(f, 3.0)));
o += (hash(floor(g * 360.0) + f * 7.0) - 0.5) * 0.13;
o *= 1.0 - 0.5 * smoothstep(0.3, 0.75, length(q - 0.5));
c = mix(c, o, min(a * 1.3, 1.0));
c *= smoothstep(0.012, -0.012, boxd(v, halfSize - 0.1) - 0.065);`,
  dust: `
float f = floor(t * 12.0);
for (int j = 0; j < 4; j++) {
  float x = hash(vec2(f, float(j) * 9.0 + 1.0));
  float on = step(1.0 - 0.7 * a, hash(vec2(f, float(j) * 5.0 + 2.0)));
  c += on * smoothstep(0.0022, 0.0, abs(q.x - x + sin(q.y * 9.0 + f) * 0.002)) * 0.35;
}
for (int j = 1; j <= 3; j++) {
  Bit b = bit(g * (5.0 + float(j) * 4.0), vec2(f * 3.37, f * 1.9), float(j), 0.3 * a);
  float d = length(b.d * vec2(1.0, 0.5 + b.id)) - 0.03 - 0.05 * b.id;
  c = mix(c, vec3(step(0.5, b.id)), b.on * smoothstep(0.03, -0.01, d) * 0.8);
}
c = mix(c, c * vec3(1.04, 1.0, 0.9), a);`,
  static: `
float f = floor(t * 30.0);
float n = hash(floor(g * 260.0) + f * vec2(13.0, 7.0));
float band = smoothstep(0.2, 0.0, abs(fract(q.y + t * 0.3) - 0.5));
c = mix(c, vec3(n), a * (0.55 + 0.4 * band));`,
  curvedTv: `
float d = max(abs(dq.x - 0.5), abs(dq.y - 0.5)) - 0.5;
c *= (1.0 - 0.18 * a * step(0.5, fract(g.y * 160.0))) * (1.0 - 0.45 * a * smoothstep(0.25, 0.72, length(q - 0.5)));
c = glowOver(c, vec3(0.12) * a * smoothstep(0.35, 0.0, length(q - vec2(0.28, 0.2))));
c *= smoothstep(0.004, -0.004, d);`,
  interlace: `
c *= 1.0 - a * 0.7 * step(0.5, fract(g.y * 70.0));`,
  strobe: `
c = mix(mix(c, vec3(1.0), 0.3 * a), c * (1.0 - 0.9 * a), step(0.5, fract(t * 5.0)));`,
  shatter: `
vec3 s = shard(g * 5.0 + 40.0);
c = glowOver(c * (1.0 - 0.18 * a * hash(s.xy + 2.0)), vec3(0.75) * smoothstep(0.035, 0.0, s.z) * min(a * 1.5, 1.0));`,
  glassBlocks: `
vec2 f = abs(fract(g / 0.11) - 0.5);
c = glowOver(c, vec3(0.22) * a * smoothstep(0.42, 0.5, max(f.x, f.y)));`,
  underwater: `
float n = 1.0 - abs(fbm(g * 5.0 + vec2(t * 0.3, t * 0.2)) - 0.47) * 7.0;
c = mix(c, c * vec3(0.35, 0.86, 1.0) + vec3(0.0, 0.05, 0.1), a);
c = glowOver(c, vec3(0.5, 0.9, 0.9) * pow(max(n, 0.0), 3.0) * 0.45 * a * (1.0 - q.y * 0.7));
c *= 1.0 - 0.35 * a * q.y;`,
  split2: `
vec2 n = vec2(2.0);
if (k == 63) {
  n = vec2(3.0);
}
if (k == 60 || k == 61) {
  n = vec2(1.0);
  if (sz.x >= sz.y) {
    n.x = float(k - 58);
  } else {
    n.y = float(k - 58);
  }
}
if (k == 64) {
  float i = floor(q.x * 2.0) + 2.0 * floor(q.y * 2.0);
  float h = fract(i * 0.27 + 0.02);
  c = mix(c, mix(hue(fract(h + 0.5)) * 0.4, mix(hue(h), vec3(1.0, 1.0, 0.85), 0.35), smoothstep(0.12, 0.85, floor(l * 4.0 + 0.5) / 4.0)), a);
}
vec2 e = min(fract(q * n), 1.0 - fract(q * n)) / n * sz;
float edge = min((n.x > 1.0 && min(g.x, sz.x - g.x) > 0.02 ? e.x : 1.0), (n.y > 1.0 && min(g.y, sz.y - g.y) > 0.02 ? e.y : 1.0));
c *= smoothstep(0.002, 0.002 + px, edge);`,
  split3: `
vec2 n = vec2(2.0);
if (k == 63) {
  n = vec2(3.0);
}
if (k == 60 || k == 61) {
  n = vec2(1.0);
  if (sz.x >= sz.y) {
    n.x = float(k - 58);
  } else {
    n.y = float(k - 58);
  }
}
if (k == 64) {
  float i = floor(q.x * 2.0) + 2.0 * floor(q.y * 2.0);
  float h = fract(i * 0.27 + 0.02);
  c = mix(c, mix(hue(fract(h + 0.5)) * 0.4, mix(hue(h), vec3(1.0, 1.0, 0.85), 0.35), smoothstep(0.12, 0.85, floor(l * 4.0 + 0.5) / 4.0)), a);
}
vec2 e = min(fract(q * n), 1.0 - fract(q * n)) / n * sz;
float edge = min((n.x > 1.0 && min(g.x, sz.x - g.x) > 0.02 ? e.x : 1.0), (n.y > 1.0 && min(g.y, sz.y - g.y) > 0.02 ? e.y : 1.0));
c *= smoothstep(0.002, 0.002 + px, edge);`,
  split4: `
vec2 n = vec2(2.0);
if (k == 63) {
  n = vec2(3.0);
}
if (k == 60 || k == 61) {
  n = vec2(1.0);
  if (sz.x >= sz.y) {
    n.x = float(k - 58);
  } else {
    n.y = float(k - 58);
  }
}
if (k == 64) {
  float i = floor(q.x * 2.0) + 2.0 * floor(q.y * 2.0);
  float h = fract(i * 0.27 + 0.02);
  c = mix(c, mix(hue(fract(h + 0.5)) * 0.4, mix(hue(h), vec3(1.0, 1.0, 0.85), 0.35), smoothstep(0.12, 0.85, floor(l * 4.0 + 0.5) / 4.0)), a);
}
vec2 e = min(fract(q * n), 1.0 - fract(q * n)) / n * sz;
float edge = min((n.x > 1.0 && min(g.x, sz.x - g.x) > 0.02 ? e.x : 1.0), (n.y > 1.0 && min(g.y, sz.y - g.y) > 0.02 ? e.y : 1.0));
c *= smoothstep(0.002, 0.002 + px, edge);`,
  split9: `
vec2 n = vec2(2.0);
if (k == 63) {
  n = vec2(3.0);
}
if (k == 60 || k == 61) {
  n = vec2(1.0);
  if (sz.x >= sz.y) {
    n.x = float(k - 58);
  } else {
    n.y = float(k - 58);
  }
}
if (k == 64) {
  float i = floor(q.x * 2.0) + 2.0 * floor(q.y * 2.0);
  float h = fract(i * 0.27 + 0.02);
  c = mix(c, mix(hue(fract(h + 0.5)) * 0.4, mix(hue(h), vec3(1.0, 1.0, 0.85), 0.35), smoothstep(0.12, 0.85, floor(l * 4.0 + 0.5) / 4.0)), a);
}
vec2 e = min(fract(q * n), 1.0 - fract(q * n)) / n * sz;
float edge = min((n.x > 1.0 && min(g.x, sz.x - g.x) > 0.02 ? e.x : 1.0), (n.y > 1.0 && min(g.y, sz.y - g.y) > 0.02 ? e.y : 1.0));
c *= smoothstep(0.002, 0.002 + px, edge);`,
  popArt: `
vec2 n = vec2(2.0);
if (k == 63) {
  n = vec2(3.0);
}
if (k == 60 || k == 61) {
  n = vec2(1.0);
  if (sz.x >= sz.y) {
    n.x = float(k - 58);
  } else {
    n.y = float(k - 58);
  }
}
if (k == 64) {
  float i = floor(q.x * 2.0) + 2.0 * floor(q.y * 2.0);
  float h = fract(i * 0.27 + 0.02);
  c = mix(c, mix(hue(fract(h + 0.5)) * 0.4, mix(hue(h), vec3(1.0, 1.0, 0.85), 0.35), smoothstep(0.12, 0.85, floor(l * 4.0 + 0.5) / 4.0)), a);
}
vec2 e = min(fract(q * n), 1.0 - fract(q * n)) / n * sz;
float edge = min((n.x > 1.0 && min(g.x, sz.x - g.x) > 0.02 ? e.x : 1.0), (n.y > 1.0 && min(g.y, sz.y - g.y) > 0.02 ? e.y : 1.0));
c *= smoothstep(0.002, 0.002 + px, edge);`,
  reflection: `
if (q.y > 0.6) {
  c = c * mix(0.95, 0.5, (q.y - 0.6) * 2.5) * vec3(0.86, 0.95, 1.05);
}`,
  blurFrame: `
float d = boxd(v, halfSize * (1.0 - 0.45 * a));
if (abs(d) < 0.002) {
  c = vec3(1.0);
}`,
  rays: `
vec2 o = g - vec2(sz.x * 0.88, -0.12);
float an = atan(o.y, o.x);
float r = vnoise(vec2(an * 13.0, t * 0.5)) * 0.65 + vnoise(vec2(an * 29.0 + 7.0, -t * 0.4)) * 0.45;
c = glowOver(c, vec3(1.0, 0.86, 0.6) * pow(r, 1.6) * a * 1.5 * exp(-length(o) * 0.75) + vec3(1.0, 0.8, 0.5) * a * 0.5 * exp(-dot(o, o) * 3.0));`,
  sparkle: `
vec3 s = vec3(0.0);
for (int j = 1; j <= 3; j++) {
  Bit b = bit(g * (3.0 + float(j) * 2.0), vec2(0.0), float(j), 0.25 + 0.6 * a);
  vec2 d = abs(b.d);
  float w = pow(0.5 + 0.5 * sin(t * (2.0 + b.id * 3.0) + b.id * 60.0), 2.5);
  s += b.on * w * (exp(-d.x * 75.0 - d.y * 10.0) + exp(-d.y * 75.0 - d.x * 10.0) + exp(-dot(d, d) * 900.0)) * mix(vec3(1.0), vec3(1.0, 0.85, 0.5), b.id);
}
c = glowOver(c, s * 1.5);`,
  rainbow: `
float r = (length(g - vec2(sz.x * 0.5, 1.12)) - 0.78 * max(1.0, sz.x * 0.75)) / 0.2;
float m = smoothstep(0.0, 0.18, r) * smoothstep(1.0, 0.82, r);
c = glowOver(c, hue(clamp(0.8 - r * 0.8, 0.0, 0.8)) * m * 0.75 * a);`,
  flare: `
vec2 p = vec2(sz.x * (0.5 + 0.34 * sin(t * 0.5 + 0.6)), 0.24 + 0.05 * cos(t * 0.7));
vec2 d = g - p;
vec3 s = vec3(1.0, 0.88, 0.68) * (0.022 / (dot(d, d) + 0.02)) + vec3(0.5, 0.7, 1.0) * exp(-abs(d.y) * 130.0) * exp(-abs(d.x) * 1.6);
vec2 ax = sz * 0.5 - p;
for (int j = 1; j <= 5; j++) {
  float e = length(g - (p + ax * float(j) * 0.52));
  float r = 0.03 + 0.035 * float((j * 3) % 5) * 0.6;
  s += hue(fract(float(j) * 0.23)) * smoothstep(r, r * 0.7, e) * 0.2;
}
c = glowOver(c, s * a);`,
  disco: `
vec3 s = vec3(0.0);
for (int j = 0; j < 7; j++) {
  float f = float(j);
  vec2 p = vec2(sz.x * (0.5 + 0.48 * sin(t * 0.9 + f * 1.9)), 0.5 + 0.45 * cos(t * 1.2 + f * 2.6));
  s += hue(fract(f / 7.0 + t * 0.12)) * exp(-dot(g - p, g - p) * 22.0);
}
c = glowOver(c * (1.0 - 0.45 * a), s * a * 0.95);`,
  laser: `
vec3 s = vec3(0.0);
for (int j = 0; j < 8; j++) {
  float f = float(j);
  vec2 o = vec2(((j & 1) == 1 ? sz.x : 0.0), sz.y);
  float an = -1.57 + (float((j & 1) * 2 - 1)) * -1.0 * (0.25 + 0.5 * (0.5 + 0.5 * sin(t * 1.3 + f * 1.3)) + f * 0.05);
  float d = abs(dot(g - o, vec2(-sin(an), cos(an))));
  s += mix(hue(fract(f * 0.13 + t * 0.07)), vec3(1.0), smoothstep(0.003, 0.0, d)) * (0.0022 / (d + 0.002));
}
c = glowOver(c * (1.0 - 0.4 * a), s * a);`,
  spotlight: `
vec2 p = vec2(sz.x * (0.5 + 0.2 * sin(t * 0.8)), 0.5 + 0.06 * cos(t * 1.1));
float m = smoothstep(0.36, 0.26, length((g - p) * vec2(1.0, 0.85)));
c *= mix(1.0 - 0.88 * a, 1.0 + 0.12 * a, m);`,
  candle: `
float f = 0.82 + 0.18 * vnoise(vec2(t * 7.0, 3.0)) + 0.08 * vnoise(vec2(t * 17.0, 9.0));
c = mix(c, c * vec3(1.22, 0.86, 0.5) * f * (1.15 - 0.85 * smoothstep(0.15, 0.8, length(q - vec2(0.5, 0.6)))), a);`,
  aurora: `
float x = g.x * 2.2 + fbm(vec2(g.x * 2.0, t * 0.2)) * 1.6;
float w = 0.3 + 0.3 * fbm(vec2(x, t * 0.25));
float y = w - q.y;
float m = smoothstep(-0.02, 0.05, y) * exp(-max(y, 0.0) * 6.0) * (0.55 + 0.6 * vnoise(vec2(x * 13.0, t * 0.8)));
c = glowOver(c * (1.0 - 0.3 * a), mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.25, 1.0), smoothstep(0.0, 0.3, y)) * m * a * 1.2);`,
  rain: `
float s = 0.0;
for (int j = 1; j <= 3; j++) {
  float z = float(j);
  vec2 w = vec2((g.x + g.y * 0.12) * (26.0 + 16.0 * z), g.y * (2.4 + z * 0.6) - t * (7.0 - z));
  vec2 id = vec2(floor(w.x), floor(w.y + hash(vec2(floor(w.x), z)) * 9.0));
  vec2 f = vec2(fract(w.x) - 0.5, fract(w.y + hash(vec2(floor(w.x), z)) * 9.0));
  s += step(1.0 - 0.75 * a, hash(id + z * 19.0)) * smoothstep(0.16, 0.0, abs(f.x)) * smoothstep(0.0, 0.5, f.y) * smoothstep(0.62, 0.55, f.y) * (0.75 - 0.15 * z);
}
c = glowOver(mix(c, vec3(l) * vec3(0.8, 0.88, 1.0), 0.4 * a) * (1.0 - 0.18 * a), vec3(0.8, 0.88, 1.0) * s);`,
  fog: `
float n = fbm(g * 2.0 + vec2(t * 0.22, fbm(g * 3.0 - vec2(t * 0.1, 0.0)) * 1.4));
c = mix(c, vec3(0.87, 0.89, 0.92), clamp(n * 1.5 * a + (a - 0.7) * 2.2 * step(0.7, a), 0.0, 1.0));`,
  embers: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  petals: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  leaves: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  bubbles: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  storm: `
float s = floor(t * 1.6);
float f = fract(t * 1.6);
float pow1 = step(0.25, hash(vec2(s, 4.0))) * exp(-f * 5.0) * (0.6 + 0.4 * step(0.5, fract(f * 9.0)));
c = mix(c, vec3(l) * vec3(0.55, 0.66, 0.95), 0.6 * a) * (1.0 - 0.45 * a);
float x = sz.x * (0.2 + 0.6 * hash(vec2(s, 8.0))) + (fbm(vec2(g.y * 3.0, s * 3.1)) - 0.47) * 0.55 + (vnoise(vec2(g.y * 26.0, s)) - 0.5) * 0.05;
c = glowOver(c, (vec3(0.55, 0.65, 0.9) * 0.55 + vec3(0.8, 0.86, 1.0) * clamp(0.0035 / abs(g.x - x), 0.0, 1.0) * smoothstep(0.85, 0.6, q.y)) * pow1 * a * 1.3);`,
  fireflies: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  smoke: `
float w = fbm(vec2(g.x * 2.6, g.y * 2.0 + t * 0.5) + fbm(g * 3.0 + vec2(0.0, t * 0.35)) * 1.5);
c = mix(c, vec3(0.78, 0.79, 0.82) * (0.55 + 0.65 * w), clamp((w - 0.42 + (q.y - 0.55) * 0.75) * 3.2, 0.0, 0.95) * a);`,
  confetti: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  hearts: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  fireworks: `
vec3 s = vec3(0.0);
for (int j = 0; j < 3; j++) {
  float f = t * 0.55 + float(j) * 0.37 + 0.12;
  vec2 id = vec2(floor(f), float(j) * 7.0);
  float p = fract(f);
  vec2 o = vec2(sz.x * (0.18 + 0.64 * hash(id + 1.0)), 0.2 + 0.3 * hash(id + 2.0));
  vec3 col = mix(hue(hash(id + 3.0)), vec3(1.0), 0.2);
  for (int i = 0; i < 22; i++) {
    float an = float(i) * TAU / 11.0 + float(i / 11) * 0.28;
    float r = (0.2 + 0.09 * float(i / 11)) * (1.0 - exp(-p * 4.0));
    vec2 e = g - o - vec2(cos(an), sin(an)) * r - vec2(0.0, p * p * 0.1);
    s += col * 0.00012 / (dot(e, e) + 0.00004) * pow(1.0 - p, 1.5);
  }
}
c = glowOver(c * (1.0 - 0.35 * a), s * a * 1.5);`,
  starFall: `
vec4 f = flying(k, g, t, a);
if (k == 78 || k == 83) {
  c = glowOver(c * (1.0 - 0.3 * a), f.rgb * f.a);
} else {
  c = mix(c, f.rgb, f.a);
}`,
  oil: `
c = mix(c, mix(vec3(l), c, 1.25), a);`,
  comic: `
vec2 r = rot(g, 0.5) / 0.009;
float d = length(fract(r) - 0.5);
vec3 o = floor(mix(vec3(l), c, 1.4) * 5.0 + 0.5) / 5.0;
o = mix(o, o * 0.72, smoothstep(0.05, -0.05, d - (0.62 - l) * 0.7));
o *= 1.0 - smoothstep(0.18, 0.5, ed);
c = mix(c, clamp(o * 1.12, vec3(0.0), vec3(1.0)), a);`,
  thermal: `
c = mix(c, ramp5(l * 1.08, vec3(0.02, 0.0, 0.14), vec3(0.36, 0.0, 0.62), vec3(0.92, 0.16, 0.3), vec3(1.0, 0.68, 0.08), vec3(1.0, 1.0, 0.8)), a);`,
  nightVision: `
float n = hash(floor(g * 300.0) + floor(t * 24.0) * 3.0);
vec3 o = vec3(0.22, 1.0, 0.34) * (pow(l, 0.7) * 1.15 + (n - 0.5) * 0.2) * (1.0 - 0.2 * step(0.5, fract(g.y * 150.0)));
c = mix(c, o * smoothstep(0.62, 0.42, length(v * vec2(min(1.0, 1.0 / sz.x), 1.0))), a);`,
  xRay: `
c = mix(c, vec3(0.55, 0.8, 1.0) * pow(1.0 - l, 1.5) * 0.9 + ed * 0.6, a);`,
  duotone: `
c = mix(c, mix(vec3(0.16, 0.05, 0.42), vec3(1.0, 0.76, 0.36), smoothstep(0.05, 0.92, l)), a);`,
  emboss: `
vec2 e = vec2(0.0028) / sz;
float d = luma(pick(dq - e).rgb) - luma(pick(dq + e).rgb);
c = mix(c, vec3(clamp(0.5 + d * 2.6, 0.0, 1.0)) * mix(vec3(1.0), c + 0.35, 0.35), a);`,
  hatch: `
float s = 1.0;
float w = 0.011;
float d1 = abs(fract((g.x + g.y) / w) - 0.5);
float d2 = abs(fract((g.x - g.y) / w) - 0.5);
float d3 = abs(fract(g.y / w * 1.3) - 0.5);
if (l < 0.78) {
  s *= smoothstep(0.05, 0.2, d1 + l * 0.12);
}
if (l < 0.52) {
  s *= smoothstep(0.05, 0.2, d2 + l * 0.12);
}
if (l < 0.3) {
  s *= smoothstep(0.05, 0.2, d3);
}
s *= 1.0 - 0.8 * ed;
c = mix(c, mix(vec3(0.12, 0.12, 0.2), vec3(0.97, 0.95, 0.89), s), a);`,
  game8: `
float n = mix(7.0, 3.0, a);
c = mix(c, floor(mix(vec3(l), c, 1.35) * n + 0.5) / n, min(a * 1.8, 1.0));`,
  hologram: `
float s = 0.72 + 0.28 * sin(g.y * 420.0 - t * 14.0);
vec3 o = mix(vec3(0.02, 0.1, 0.22), vec3(0.4, 0.95, 1.0), pow(l, 0.85)) * s + vec3(0.3, 0.8, 1.0) * ed * 0.75;
c = mix(c, o * (0.93 + 0.07 * sin(t * 31.0)) + vec3(0.35, 0.8, 1.0) * smoothstep(0.03, 0.0, abs(fract(q.y * 0.5 - t * 0.2) - 0.25)) * 0.35, a);`,
  redOnly: `
float m = smoothstep(0.08, 0.28, c.r - max(c.g, c.b));
c = mix(c, mix(vec3(l) * 0.94, c * vec3(1.12, 0.92, 0.92), m), a);`,
  blueprint: `
float gr = step(0.965, max(fract(g.x * 14.0), fract(g.y * 14.0)));
vec3 o = mix(vec3(0.05, 0.2, 0.52), vec3(0.09, 0.29, 0.66), l) + gr * 0.09 + smoothstep(0.08, 0.5, ed) * vec3(0.8, 0.85, 0.9);
c = mix(c, o, a);`,
  stencil: `
c = mix(c, mix(vec3(0.1, 0.1, 0.12), vec3(0.98, 0.93, 0.8), smoothstep(0.43, 0.47, l + (hash(floor(g * 380.0)) - 0.5) * 0.05)), a);`,
  watercolor: `
float p = 0.9 + 0.14 * fbm(g * 46.0) + 0.05 * vnoise(g * 180.0);
float e = ed;
c = mix(c, clamp(mix(vec3(1.0), c, 0.82) * p * (1.0 - e * 0.35) + 0.04, vec3(0.0), vec3(1.0)), a);`,
  matrix: `
vec2 w = g / vec2(0.017, 0.026);
vec2 id = floor(w);
float h = hash(vec2(id.x, 3.0));
float f = fract(id.y / 34.0 * (0.7 + h * 0.6) - t * (0.35 + 0.5 * h) + h * 7.0);
vec2 sub = floor(fract(w) * vec2(4.0, 6.0));
float ink = step(0.48, hash(sub + id * 7.0 + floor(t * 3.0 + h * 9.0))) * step(sub.x, 2.5) * step(sub.y, 4.5);
float s = ink * pow(f, 3.5);
c = glowOver(mix(c, c * vec3(0.3, 0.55, 0.36), a), mix(vec3(0.1, 0.95, 0.35), vec3(0.85, 1.0, 0.9), smoothstep(0.95, 1.0, f)) * s * a * 1.3);`,
  viewfinder: `
vec2 th = abs(fract(q * 3.0) - 0.5);
float lineAt = max(step(0.5 - 0.0045 / sz.x, th.x), step(0.5 - 0.0045, th.y)) * step(0.02, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)));
vec2 e = abs(v) - vec2(0.13, 0.1);
float on = ((abs(e.x) < 0.0026 && e.y < 0.0026 && e.y > -0.035) || (abs(e.y) < 0.0026 && e.x < 0.0026 && e.x > -0.035) ? 1.0 : 0.0);
c = mix(c, vec3(1.0), lineAt * 0.45 * a);
c = mix(c, vec3(0.4, 1.0, 0.55), on * min(a * 1.6, 1.0));
c *= 1.0 - 0.55 * a * step(0.0, max(abs(q.x - 0.5), abs(q.y - 0.5)) - 0.46);`,
  brokenBlocks: `
vec2 id = floor(g / vec2(0.13, 0.055));
float s = floor(t * 7.0);
float h = hash(id + s * 3.1 + 9.0);
if (h > 1.0 - a * 0.16) {
  c = c.gbr;
} else if (h > 1.0 - a * 0.24) {
  c = 1.0 - c;
}`,
  scanBar: `
float y = fract(t * 0.35);
float d = q.y - y;
float trail = exp(min(d, 0.0) * 9.0) * step(d, 0.0);
float gr = step(0.93, max(fract(g.x * 22.0), fract(g.y * 22.0)));
c = glowOver(c, (vec3(0.1, 0.75, 0.85) * trail * (0.35 + 0.65 * gr) + vec3(0.7, 1.0, 1.0) * smoothstep(0.006, 0.0, abs(d))) * a);`,
  horror: `
float f = 0.7 + 0.3 * vnoise(vec2(t * 11.0, 1.0));
vec3 o = mix(vec3(l), c, 0.35) * vec3(0.86, 0.98, 0.86) * f;
float n = smoothstep(0.22, 0.72, length((q - 0.5) * (1.0 + 0.12 * (fbm(g * 5.0 + t * 0.4) - 0.47))) + 0.2 * (fbm(g * 4.0) - 0.47));
c = mix(c, mix(pow(o, vec3(1.25)), vec3(0.16, 0.0, 0.0), n * 0.92) + (hash(floor(g * 340.0) + floor(t * 24.0) * 5.0) - 0.5) * 0.07, a);`,
  flicker: `
c *= 1.0 - a * (0.3 + 0.6 * step(0.45, hash(vec2(floor(t * 11.0), 6.0))));`,
  binoculars: `
float r = 0.31;
float d = min(length(v - vec2(0.2, 0.0)), length(v + vec2(0.2, 0.0))) - r;
c *= mix(1.0, smoothstep(0.012, -0.012, d) * (1.0 - 0.5 * smoothstep(-0.14, 0.0, d)), min(a * 1.6, 1.0));`,
  opening: `
float e = 1.0 - pow(1.0 - clamp(t / 1.8, 0.0, 1.0), 2.0);
if (abs(q.y - 0.5) > 0.5 * mix(1.0 - a, 1.0, e)) {
  c = vec3(0.0);
  al = 1.0;
}`,
}

/** How far inside the new clip a point is: above 0 it shows. In reach: w (0..1), v, asp, k, e, r, full. */
export const WIPE: Record<string, string> = {
  '11': `
float s = max(k * full * 3.4, 0.0001);
return -heart(vec2(v.x / s, 0.52 - v.y / s)) * s;`,
  '12': `
return k * (asp.x + 1.04) * 0.5 - 0.01 - (abs(v.x) + abs(v.y));`,
  '13': `
vec2 p = v / 0.13;
vec2 s = vec2(1.0, 1.7320508);
vec2 a = p - s * floor(p / s) - s * 0.5;
vec2 p2 = p - s * 0.5;
vec2 b = p2 - s * floor(p2 / s) - s * 0.5;
vec2 h = a;
if (dot(b, b) < dot(a, a)) {
  h = b;
}
float d = max(dot(abs(h), vec2(0.5, 0.8660254)), abs(h.x));
return (clamp(k * 2.0 - w.x, 0.0, 1.0) * 0.78 - 0.12 - d) * 0.13;`,
  '14': `
return (e - fract(w.x * 10.0)) * 0.2;`,
  '15': `
vec2 c = v / 0.2;
float odd = fract((floor(c.x) + floor(c.y)) * 0.5) * 2.0;
return (clamp(k * 2.0 - odd, 0.0, 1.0) * 1.12 - 0.06 - fract(c.x)) * 0.2;`,
  '16': `
return (r - hash(floor(v / 0.075) + 50.0)) * 0.5;`,
  '17': `
return (r - clamp(fbm(v * 5.0 + 23.0) * 0.8 + length(v) / full * 0.45 - 0.1, 0.0, 1.0)) * 0.5;`,
  '18': `
return k * 1.16 - 0.08 - w.x + sin(w.y * 16.0 + k * 9.0) * 0.04 + sin(w.y * 37.0) * 0.01;`,
  '19': `
return max(k * 0.54 - 0.01 - abs(v.y), (k * 0.54 - 0.01) * asp.x - abs(v.x));`,
  '20': `
return e * 0.5 - abs(w.y - 0.5);`,
  '21': `
return e - (1.0 - w.x + w.y) * 0.5;`,
  '22': `
return e - abs(atan(v.x, -v.y)) / 3.1415927;`,
  '23': `
return (r - fract((v.x + v.y) * 5.0)) * 0.2;`,
  '24': `
return (clamp(k * 2.0 - w.x, 0.0, 1.0) - 0.12 - length(fract(v / 0.085) - 0.5)) * 0.085;`,
  '25': `
float a = atan(v.y, v.x) / TAU + 0.5;
return (r - (floor(length(v) / full * 4.0 - a) + 1.0 + a) / 5.0) * 0.8;`,
  '26': `
return k * 1.2 - 0.1 - w.x + (abs(fract(w.y * 6.0) - 0.5) - 0.25) * 0.3;`,
  '27': `
return (r - clamp(fbm(v * 4.0 + 61.0) * 1.25 - 0.08, 0.0, 1.0)) * 0.35;`,
  '28': `
return k * (asp.x * 0.433 + 0.29) - 0.01 - max(abs(v.x) * 0.866 - v.y * 0.5, v.y);`,
  '29': `
float row = floor(w.y * 9.0);
float x = (fract(row * 0.5) > 0.2 ? 1.0 - w.x : w.x);
return clamp(k * 1.5 - hash(vec2(row, 5.0)) * 0.5, 0.0, 1.0) * 1.04 - 0.02 - x;`,
  '30': `
float y = w.y * 5.0 + (vnoise(vec2(w.x * 5.0, 2.0)) - 0.5) * 0.35;
float row = clamp(floor(y), 0.0, 4.0);
float x = (fract(row * 0.5) > 0.2 ? 1.0 - w.x : w.x);
return clamp(k * 3.0 - row * 0.5, 0.0, 1.0) * 1.3 - 0.15 - x - (vnoise(vec2(x * 2.5, w.y * 130.0)) - 0.5) * 0.2;`,
  '31': `
return (k * 1.3 - 0.15 - clamp(fbm(v * 2.6 + 11.0) * 1.9 - 0.4, 0.0, 1.0)) * 0.06;`,
  '32': `
return length(v) - (1.0 - k) * (full + 0.02) + 0.01;`,
  '33': `
return (r - max(abs(v.x) / asp.x, abs(v.y)) * 2.0) * 0.5;`,
  '34': `
vec2 id = floor(v / 0.09);
return (r - clamp(length((id + 0.5) * 0.09) / full * 0.7 + hash(id + 30.0) * 0.3, 0.0, 1.0)) * 0.5;`,
  '35': `
return clamp(k * 1.7 - floor(w.y * 6.0) * 0.14, 0.0, 1.0) * 1.24 - 0.02 - w.x;`,
  '36': `
return clamp(k * 1.7 - floor(w.x * 6.0) * 0.14, 0.0, 1.0) * 1.24 - 0.02 - (1.0 - w.y);`,
  '37': `
return k * 0.64 - 0.02 - abs(w.x - 0.5) + sin(w.y * 3.1415927) * 0.05 * (1.0 - k);`,
  '38': `
return k * (full + 0.14) - 0.01 - length(v);`,
}

/** The parts that change the colours, the edges and the opacity of a layer, in the order `shader.ts` puts them. */
export const PARTS = {
  denoise: `
float dn = TONE2.y;
if (dn > 0.0) {
  vec3 s = vec3(0.0);
  float w = 0.0;
  float sig = 0.02 + dn * 0.16;
  vec3 base = (c * 2.0 + colourAt(p + vec2(t.x, t.y)).rgb + colourAt(p + vec2(-t.x, t.y)).rgb + colourAt(p + vec2(t.x, -t.y)).rgb + colourAt(p - vec2(t.x, t.y)).rgb) / 6.0;
  vec3 center = mix(c, base, dn);
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec3 d = colourAt(p + vec2(float(i), float(j)) * t).rgb;
      vec3 e = d - center;
      float k = exp(-float(i * i + j * j) / 5.0 - dot(e, e) / (2.0 * sig * sig));
      s += d * k;
      w += k;
    }
  }
  c = s / w;
}`,
  sharpen: `
float sh = TONE2.x;
if (sh != 0.0) {
  vec3 b = (colourAt(p + vec2(t.x, 0.0)).rgb + colourAt(p - vec2(t.x, 0.0)).rgb + colourAt(p + vec2(0.0, t.y)).rgb + colourAt(p - vec2(0.0, t.y)).rgb) * 0.25;
  c = clamp(c + (c - b) * sh * 2.0, vec3(0.0), vec3(1.0));
}`,
  key: `
vec2 kc = cbcr(KEY0.rgb);
vec2 pc = cbcr(c);
float lo = KEY1.x * 0.6;
float keep = smoothstep(lo, lo + max(KEY1.y * 0.5, 0.004), distance(pc, kc));
float dark = clamp((luma(KEY0.rgb) - luma(c)) / max(luma(KEY0.rgb), 0.05) - 0.12, 0.0, 1.0) * KEY0.w;
c = mix(c * step(0.0001, keep), c, keep);
a *= max(keep, dark * 0.9);
vec2 dir = normalize(kc + vec2(0.00001));
vec2 r = pc - dir * (max(dot(pc, dir), 0.0) * KEY1.z);
float y = dot(c, vec3(0.299, 0.587, 0.114));
c = clamp(vec3(y + 1.402 * r.y, y - 0.34414 * r.x - 0.71414 * r.y, y + 1.772 * r.x), vec3(0.0), vec3(1.0));`,
  tone: `
float wide = max(TONE4.x, abs(TONE3.x));
if (wide > 0.0) {
  float l = luma(c);
  float n = luma(disk(q, 0.045, 22).rgb);
  float hdr = TONE4.x;
  float lift = (1.0 - smoothstep(0.0, 0.55, n)) * (0.95 * hdr + 0.5 * TONE3.x);
  float tame = smoothstep(0.55, 1.0, n) * (0.28 * hdr + 0.12 * TONE3.x);
  c *= (1.0 + lift) * (1.0 - tame);
  float fine = (l - n) * (0.75 * hdr + 0.3 * TONE3.x);
  c = max(c + fine, vec3(0.0));
  c = max(mix(vec3(luma(c)), c, 1.0 + 0.16 * hdr), vec3(0.0));
}
c *= exp2(TONE0.x * 1.5);
if (TONE2.w != 0.0) {
  c = pow(max(c, vec3(0.0)), vec3(exp2(-TONE2.w * 0.9)));
}
c *= vec3(1.0 + TONE0.w * 0.25, 1.0 - TONE1.x * 0.18, 1.0 - TONE0.w * 0.25);
float l0 = clamp(luma(c), 0.0, 1.0);
c += (c * 0.9 + 0.06) * TONE1.z * (1.0 - smoothstep(0.0, 0.5, l0));
if (TONE1.y > 0.0) {
  c += (1.0 - c) * TONE1.y * 0.6 * smoothstep(0.45, 1.0, l0);
} else {
  c += c * TONE1.y * 0.5 * smoothstep(0.45, 1.0, l0);
}
float con = 1.0 + TONE0.y;
if (TONE0.y < 0.0) {
  con = 1.0 + TONE0.y * 0.7;
}
c = (c - 0.5) * con + 0.5;
c = mix(vec3(luma(c)), c, 1.0 + TONE0.z);
if (TONE3.y != 0.0) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  vec2 iq = rot(vec2(dot(c, vec3(0.596, -0.274, -0.322)), dot(c, vec3(0.211, -0.523, 0.312))), TONE3.y * 3.1415927);
  c = vec3(y + 0.956 * iq.x + 0.621 * iq.y, y - 0.272 * iq.x - 0.647 * iq.y, y - 1.106 * iq.x + 1.703 * iq.y);
}
c = clamp(c, vec3(0.0), vec3(1.0));
if (TONE3.z > 0.0) {
  c = mix(c, c * 0.72 + vec3(0.15, 0.15, 0.165), TONE3.z);
}`,
  lamp: `
if (LAMP0.z > 0.0 || LAMP1.w > 0.0) {
  vec2 sz = size();
  vec2 d = (vUv - LAMP0.xy) * sz / sz.y;
  vec2 e = vec2(0.014) / sz;
  vec2 g = vec2(luma(pick(q + vec2(e.x, 0.0)).rgb) - luma(pick(q - vec2(e.x, 0.0)).rgb), luma(pick(q + vec2(0.0, e.y)).rgb) - luma(pick(q - vec2(0.0, e.y)).rgb));
  vec3 n = normalize(vec3(g * -1.6, 1.0));
  float face = max(dot(n, normalize(vec3(-d, 0.45))), 0.0);
  float fall = exp(-dot(d, d) / (2.0 * LAMP0.w * LAMP0.w));
  c *= 1.0 - 0.75 * LAMP1.w * (1.0 - fall);
  vec3 l = LAMP1.rgb * LAMP0.z * fall * (0.25 + 0.95 * face);
  c = c * (1.0 + 0.95 * l) + l * 0.13;
  float top = max(c.r, max(c.g, c.b));
  if (top > 0.8) {
    c *= (0.8 + 0.2 * (1.0 - exp(-(top - 0.8) / 0.2))) / top;
  }
}`,
  grain: `
if (TONE3.w > 0.0) {
  vec2 g = floor(vUv * size() * 540.0);
  float r = hash(g + floor(TONE4.y * 24.0) * 13.0) + hash(g + 91.0 + floor(TONE4.y * 24.0) * 7.0) - 1.0;
  c = clamp(c + r * 0.28 * TONE3.w * (1.0 - 0.5 * luma(c)), vec3(0.0), vec3(1.0));
}`,
  vignette: `
if (TONE1.w != 0.0) {
  float k = smoothstep(0.25, 0.75, length(vUv - 0.5));
  if (TONE1.w > 0.0) {
    c *= 1.0 - TONE1.w * k;
  } else {
    c += (1.0 - c) * -TONE1.w * k;
  }
}`,
  mask: `
int shape = SHAPE;
float asp = LAYER.x;
vec2 m0 = (vUv - 0.5 - MASK0.xy) * vec2(asp, 1.0);
float cs = cos(MASK1.x);
float sn = sin(MASK1.x);
vec2 m = vec2(m0.x * cs + m0.y * sn, -m0.x * sn + m0.y * cs);
vec2 hs = max(MASK0.zw * 0.5 * vec2(asp, 1.0), vec2(0.0005));
float mn = min(hs.x, hs.y);
float d = 0.0;
if (shape == 1) {
  d = (length(m / hs) - 1.0) * mn;
} else if (shape == 2) {
  vec2 e = abs(m) - hs;
  d = length(max(e, vec2(0.0))) + min(max(e.x, e.y), 0.0);
} else if (shape == 3) {
  d = m.y;
} else if (shape == 4) {
  d = abs(m.y) - hs.y;
} else if (shape == 5) {
  d = heart(vec2(m.x / hs.x * 0.6, 0.55 - m.y / hs.y * 0.55)) * mn / 0.58;
} else {
  d = star(m / hs * vec2(1.0, 0.95), 1.0) * mn;
}
float f = max(MASK1.y * 0.5, foot.y * 0.5 + 0.00001);
float ma = 1.0 - smoothstep(-f, f, d);
if (MASK1.z > 0.5) {
  ma = 1.0 - ma;
}
a *= ma;`,
}
