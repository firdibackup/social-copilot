import { expect, it } from 'vitest'
import en from '../../../messages/en/video.json'
import id from '../../../messages/id/video.json'
import library from './music-library.json'
import { JOB_STEPS, VIDEO_ERRORS } from './options'
import sounds from './sound-library.json'
import { ANIMS, FILTERS, MOTIONS, TRANSITIONS, VOICE_EFFECTS } from './validate'

it.each([['id', id], ['en', en]] as const)('every code and choice has a text in %s', (_locale, texts) => {
  expect(Object.keys(texts.errors).toSorted()).toEqual([...VIDEO_ERRORS].toSorted())
  expect(Object.keys(texts.steps).toSorted()).toEqual(JOB_STEPS.map((step) => step || 'waiting').toSorted())
  expect(Object.keys(texts.audioPanel.labels).toSorted()).toEqual([...new Set([...library, ...sounds].map((track) => track.label))].toSorted())
  expect(Object.keys(texts.choices.motion).toSorted()).toEqual([...MOTIONS].toSorted())
  expect(Object.keys(texts.choices.filter).toSorted()).toEqual([...FILTERS].toSorted())
  expect(Object.keys(texts.choices.transition).toSorted()).toEqual([...TRANSITIONS].toSorted())
  expect(Object.keys(texts.choices.effect).toSorted()).toEqual(['none', ...VOICE_EFFECTS].toSorted())
  expect(Object.keys(texts.choices.anim).toSorted()).toEqual([...ANIMS].toSorted())
})
