import { expect, it } from 'vitest'
import { emptyDoc, newClip } from './defaults'
import { hasEffects, shaderOf } from './engine/fx/shader'
import { FX_GROUPS, FX_KINDS, MORE_TRANSITIONS, TRANSITION_GROUPS } from './engine/fx/catalogue'
import { InvalidVideoDoc, parseVideoDoc, TRANSITIONS } from './validate'

const doc = (effects: unknown) => ({ ...emptyDoc('9:16'), clips: [{ ...newClip({ kind: 'color', color: '#112233' }, 2000), effects }] })
const read = (effects: unknown) => parseVideoDoc(doc(effects)).clips[0].effects

it('keeps what the shader knows, pulls numbers into range and drops the rest', () => {
  expect(read({
    fx: [{ kind: 'blur', amount: 7, speed: -1, more: 1 }], adjust: { exposure: -3, sharpen: -1, hue: 0, other: 1 },
    mask: { shape: 'heart', x: 0, y: 0, width: 9, height: 0.5, rotation: 30, feather: 0.1, invert: 'yes' }, lamp: null, other: 1,
  })).toEqual({
    fx: [{ kind: 'blur', amount: 1, speed: 0 }], adjust: { exposure: -1 },
    mask: { shape: 'heart', x: 0, y: 0, width: 2, height: 0.5, rotation: 30, feather: 0.1 },
  })
  expect(read({ adjust: { hue: 0 } })).toBeUndefined()
})

it('refuses an unknown effect, a colour that is none and a fifth effect', () => {
  const one = { kind: 'blur', amount: 1, speed: 1 }
  for (const wrong of [{ fx: [{ ...one, kind: 'toString' }] }, { fx: Array(5).fill(one) }, { key: { color: 'red', similarity: 0, smooth: 0, spill: 0, shadow: 0 } }]) {
    expect(() => parseVideoDoc(doc(wrong))).toThrow(InvalidVideoDoc)
  }
})

it('offers every effect and transition in exactly one group', () => {
  expect(Object.values(FX_GROUPS).flat().toSorted()).toEqual([...FX_KINDS].toSorted())
  expect(['none', ...Object.values(TRANSITION_GROUPS).flat()].toSorted()).toEqual([...TRANSITIONS].toSorted())
  expect(new Set([...FX_KINDS]).size).toBe(110)
  expect(new Set([...MORE_TRANSITIONS]).size).toBe(90)
})

it('builds one program for a kind of layer, whatever its sliders say', () => {
  const at = (amount: number, seconds: number) => shaderOf({ fx: [{ kind: 'vhs', amount, speed: 1 }] }, 540, 960, 960, seconds)
  expect(at(0.2, 1).key).toBe(at(0.9, 5).key)
  expect(at(0.2, 1).values).not.toEqual(at(0.9, 5).values)
  expect(hasEffects({ fx: [{ kind: 'vhs', amount: 0, speed: 1 }], adjust: {} })).toBe(false)
})
