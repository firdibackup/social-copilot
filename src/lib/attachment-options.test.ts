import { describe, expect, it } from 'vitest'
import { readAttachmentRole, readIdeaAttachment } from './attachment-options'

describe('the picture kept with an idea', () => {
  it('reads what is stored, and a role it does not know as not chosen yet', () => {
    expect(readIdeaAttachment({ path: 'brand/u/lampiran/a.jpg', role: 'design' })).toEqual({ path: 'brand/u/lampiran/a.jpg', role: 'design' })
    expect(readIdeaAttachment({ path: 'brand/u/lampiran/a.jpg', role: 'poster' })).toEqual({ path: 'brand/u/lampiran/a.jpg', role: null })
    expect(readAttachmentRole('read')).toBe('read')
  })

  it('reads an idea from before, or a broken value, as having no picture', () => {
    for (const value of [null, undefined, '', 'a.jpg', {}, { path: '' }, { role: 'show' }]) expect(readIdeaAttachment(value)).toBeNull()
  })
})
