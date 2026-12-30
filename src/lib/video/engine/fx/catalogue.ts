import type { Transition } from '../../doc'

/** Every effect and added transition, in the groups the panels show. The kinds and groups are CanCut 0.5.2's (MIT, see LICENSE-CANCUT.txt). */

/** The place of an effect in this list is its number in the shader. */
export const FX_KINDS = [
  'blur', 'motionBlur', 'zoomBlur', 'glow', 'rgbSplit', 'glitch', 'mosaic', 'grain', 'oldFilm', 'vhs', 'shake', 'zoomPulse', 'flash', 'mirror', 'kaleido',
  'wave', 'fisheye', 'halftone', 'neon', 'invert', 'posterize', 'lightLeak', 'letterbox', 'snow', 'scanline', 'sketch', 'vBlur', 'spinBlur', 'tiltShift',
  'edgeBlur', 'focusPulse', 'bokeh', 'camcorder', 'filmStrip', 'polaroid', 'super8', 'dust', 'static', 'curvedTv', 'interlace', 'swing', 'jump', 'roll',
  'heartbeat', 'pushIn', 'slowSpin', 'handheld', 'strobe', 'swirl', 'ripple', 'bulge', 'pinch', 'glass', 'shatter', 'heat', 'glassBlocks', 'underwater',
  'tunnel', 'tinyPlanet', 'split2', 'split3', 'split4', 'split9', 'popArt', 'reflection', 'blurFrame', 'rays', 'sparkle', 'rainbow', 'flare', 'disco',
  'laser', 'spotlight', 'candle', 'aurora', 'rain', 'fog', 'embers', 'petals', 'leaves', 'bubbles', 'storm', 'fireflies', 'smoke', 'confetti', 'hearts',
  'fireworks', 'starFall', 'oil', 'comic', 'thermal', 'nightVision', 'xRay', 'duotone', 'emboss', 'hatch', 'game8', 'hologram', 'redOnly', 'blueprint',
  'stencil', 'watercolor', 'matrix', 'viewfinder', 'brokenBlocks', 'scanBar', 'horror', 'flicker', 'binoculars', 'opening',
] as const
export type FxKind = (typeof FX_KINDS)[number]

export const FX_GROUPS = {
  basic: ['blur', 'glow', 'edgeBlur', 'tiltShift', 'focusPulse', 'motionBlur', 'vBlur', 'zoomBlur', 'spinBlur', 'mosaic', 'flash', 'letterbox', 'opening'],
  motion: ['shake', 'zoomPulse', 'heartbeat', 'jump', 'swing', 'roll', 'handheld', 'pushIn', 'slowSpin', 'strobe'],
  retro: ['oldFilm', 'super8', 'grain', 'dust', 'vhs', 'camcorder', 'filmStrip', 'polaroid', 'curvedTv', 'scanline', 'interlace', 'static'],
  glitch: ['glitch', 'rgbSplit', 'brokenBlocks', 'hologram', 'matrix', 'scanBar', 'viewfinder', 'game8'],
  light: ['lightLeak', 'rays', 'flare', 'bokeh', 'sparkle', 'rainbow', 'aurora', 'candle', 'spotlight', 'disco', 'laser'],
  nature: ['snow', 'rain', 'storm', 'fog', 'smoke', 'embers', 'petals', 'leaves', 'bubbles', 'fireflies', 'underwater'],
  party: ['confetti', 'hearts', 'fireworks', 'starFall'],
  split: ['split2', 'split3', 'split4', 'split9', 'popArt', 'mirror', 'blurFrame', 'binoculars'],
  distort: ['wave', 'ripple', 'swirl', 'fisheye', 'bulge', 'pinch', 'heat', 'glass', 'glassBlocks', 'shatter', 'kaleido', 'tunnel', 'tinyPlanet', 'reflection'],
  art: ['sketch', 'oil', 'watercolor', 'comic', 'hatch', 'halftone', 'neon', 'emboss', 'stencil', 'blueprint', 'duotone', 'posterize', 'redOnly'],
  mood: ['horror', 'flicker', 'nightVision', 'thermal', 'xRay', 'invert'],
} as const satisfies Record<string, readonly FxKind[]>

/** Drawn by `transitions.ts` beside this file; the older ones are in `../transitions.ts`. */
export const MORE_TRANSITIONS = [
  'wipeRight', 'wipeDown', 'diagonal', 'whip', 'zoomBlur', 'star', 'split', 'clock', 'blinds', 'pixelate', 'pushRight', 'pushDown', 'whipRight', 'whipUp',
  'whipDown', 'zoomOut', 'zoomSpin', 'spinBack', 'swing', 'drop', 'flipH', 'flipV', 'cube', 'cubeUp', 'stretch', 'stretchUp', 'shake', 'spinBlur',
  'motionBlur', 'lightLeak', 'flare', 'rays', 'bloom', 'strobe', 'burn', 'neon', 'invert', 'rgbSplit', 'static', 'blocks', 'vhs', 'hologram', 'swirl',
  'ripple', 'shatter', 'wave', 'fisheye', 'glass', 'heat', 'glassBlocks', 'heart', 'diamond', 'triangle', 'box', 'iris', 'cross', 'hexagons', 'dots',
  'checker', 'mosaic', 'scatter', 'vBlinds', 'stripes', 'splitV', 'diagonalBack', 'fan', 'spiral', 'zigzag', 'waveEdge', 'slices', 'ink', 'clouds',
  'brush', 'fog', 'confetti', 'hearts', 'petals', 'bubbles', 'panZoom', 'panTilt', 'roll', 'bars', 'barsUp', 'curtain', 'ring', 'snowfall', 'sparkles',
  'film', 'mirror', 'kaleido',
] as const
export type MoreTransition = (typeof MORE_TRANSITIONS)[number]

export const TRANSITION_GROUPS = {
  basic: ['fade', 'fadeBlack', 'fadeWhite', 'blur', 'pixelate', 'bloom', 'invert'],
  wipe: ['wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'diagonal', 'diagonalBack', 'split', 'splitV', 'clock', 'fan', 'blinds', 'vBlinds', 'stripes', 'zigzag', 'waveEdge', 'slices'],
  slide: ['slideLeft', 'slideRight', 'slideUp', 'slideDown', 'pushLeft', 'pushRight', 'pushUp', 'pushDown', 'drop', 'swing'],
  camera: ['whip', 'whipRight', 'whipUp', 'whipDown', 'zoom', 'zoomOut', 'zoomBlur', 'zoomSpin', 'spin', 'spinBack', 'flipH', 'flipV', 'cube', 'cubeUp', 'stretch', 'stretchUp', 'shake', 'spinBlur', 'motionBlur', 'panZoom', 'panTilt', 'roll'],
  light: ['lightLeak', 'flare', 'rays', 'strobe', 'neon', 'burn'],
  glitch: ['glitch', 'rgbSplit', 'static', 'blocks', 'vhs', 'hologram'],
  distort: ['swirl', 'ripple', 'wave', 'shatter', 'fisheye', 'glass', 'glassBlocks', 'heat', 'mirror', 'kaleido'],
  shape: ['circle', 'iris', 'star', 'heart', 'diamond', 'triangle', 'box', 'cross', 'hexagons', 'dots', 'checker', 'mosaic', 'scatter', 'spiral'],
  nature: ['ink', 'clouds', 'brush', 'fog', 'petals', 'bubbles'],
  party: ['confetti', 'hearts'],
  overlay: ['snowfall', 'sparkles', 'film'],
  graphic: ['bars', 'barsUp', 'curtain', 'ring'],
} as const satisfies Record<string, readonly Transition[]>
