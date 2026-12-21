import { describe, expect, it } from 'vitest'
import { editTrail, slideVersions, type EditStep } from './slide-edit-options'

// Slide A was edited to B, B to C; then the owner went back to B and edited it to D.
const STEPS: EditStep[] = [
  { from: 'A', to: 'B', instruction: 'tambah rumah Hiro' },
  { from: 'B', to: 'C', instruction: 'jadi malam' },
  { from: 'B', to: 'D', instruction: 'buat sejajar' },
]

describe('slideVersions', () => {
  it('undoes to the image an edit started from and redoes to the newest image drawn from it', () => {
    expect(slideVersions(STEPS, 'D')).toEqual({ undo: 'B', redo: null })
    expect(slideVersions(STEPS, 'B')).toEqual({ undo: 'A', redo: 'D' })
    expect(slideVersions(STEPS, 'A')).toEqual({ undo: null, redo: 'B' })
    expect(slideVersions(STEPS, 'X')).toEqual({ undo: null, redo: null })
  })
})

describe('editTrail', () => {
  it('lists what made the image, oldest first, without edits that were undone', () => {
    expect(editTrail(STEPS, 'D', 5)).toEqual(['tambah rumah Hiro', 'buat sejajar'])
    expect(editTrail(STEPS, 'D', 1)).toEqual(['buat sejajar'])
    expect(editTrail(STEPS, 'A', 5)).toEqual([])
  })
})
