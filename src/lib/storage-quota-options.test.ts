import { describe, expect, it } from 'vitest'
import { formatStorage, storageRooms } from '@/lib/storage-quota-options'

const MB = 1024 * 1024

describe('storage meter', () => {
  it('shows a plan one room and a free account its two', () => {
    expect(storageRooms({ used: 300 * MB, video: 200 * MB, quota: 1000 * MB, videoQuota: null }))
      .toEqual([{ kind: 'all', used: 300 * MB, quota: 1000 * MB, left: 700 * MB, percent: 30, state: 'ok' }])
    expect(storageRooms({ used: 230 * MB, video: 190 * MB, quota: 50 * MB, videoQuota: 200 * MB })).toEqual([
      { kind: 'photos', used: 40 * MB, quota: 50 * MB, left: 10 * MB, percent: 80, state: 'low' },
      { kind: 'video', used: 190 * MB, quota: 200 * MB, left: 10 * MB, percent: 95, state: 'low' },
    ])
  })

  it('never shows less than nothing left, nor 100% while something fits', () => {
    expect(storageRooms({ used: 60 * MB, video: 0, quota: 50 * MB, videoQuota: null })[0]).toMatchObject({ left: 0, percent: 100, state: 'full' })
    expect(storageRooms({ used: 50 * MB - 1, video: 0, quota: 50 * MB, videoQuota: null })[0]).toMatchObject({ percent: 99, state: 'low' })
  })

  it('writes sizes the way the language does, used and left adding up', () => {
    expect([formatStorage(512.44 * MB, 'id'), formatStorage(1000 * MB, 'id'), formatStorage(1000 * MB, 'en')]).toEqual(['512,4 MB', '1.000 MB', '1,000 MB'])
    expect([formatStorage(0, 'id'), formatStorage(1000, 'id')]).toEqual(['0 MB', '0,1 MB'])
  })
})
