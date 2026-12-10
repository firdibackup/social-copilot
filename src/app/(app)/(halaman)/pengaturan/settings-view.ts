/**
 * Which Pengaturan a user sees. Onboarded users get every section, paid or on the free trial: the free trial
 * includes connecting Instagram (it earns bonus content). Before onboarding, a paying user is sent to finish
 * brand setup and anyone else sees only plans and account removal.
 */
export function settingsView({ paid, onboarded }: { paid: boolean; onboarded: boolean }): 'full' | 'setup' | 'inactive' {
  if (onboarded) return 'full'
  return paid ? 'setup' : 'inactive'
}
