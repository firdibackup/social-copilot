import { describe, expect, it } from 'vitest'
import { settingsView } from './settings-view'

describe('settingsView', () => {
  it('gives a free-trial user who finished onboarding the full page, Instagram included', () => {
    expect(settingsView({ paid: false, onboarded: true })).toBe('full')
    expect(settingsView({ paid: true, onboarded: true })).toBe('full')
  })

  it('sends a paying user to brand setup and keeps the rest on plans before onboarding', () => {
    expect(settingsView({ paid: true, onboarded: false })).toBe('setup')
    expect(settingsView({ paid: false, onboarded: false })).toBe('inactive')
  })
})
