import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP = fileURLToPath(new URL('../../', import.meta.url))
const read = (file: string) => readFileSync(APP + file, 'utf8')
/** The dialogs on the way into and out of the video editor, and the state that keeps each of them open. */
const DIALOGS: Record<string, { owner: string; close: string }> = {
  '(halaman)/video/new-video.tsx': { owner: '(halaman)/video/video-list.tsx', close: 'setCreating(false)' },
  '(halaman)/boost/reel-dialog.tsx': { owner: '(halaman)/boost/ideas-view.tsx', close: 'setAsking(null)' },
  'video/[id]/publish-dialog.tsx': { owner: 'video/[id]/editor.tsx', close: 'setFinishAt(null)' },
  'video/[id]/record-dialog.tsx': { owner: 'video/[id]/panel-voice.tsx', close: 'setRecording(false)' },
  'video/[id]/schedule-post.tsx': { owner: 'video/[id]/editor.tsx', close: 'setFinishAt(null)' },
  'video/[id]/timeline-menu.tsx': { owner: 'video/[id]/timeline-view.tsx', close: 'setHelp(false)' },
}
/** What a component does when its page is left: the cleanup of its layout effects. */
const onLeave = (source: string) => source.split('useLayoutEffect(').slice(1).map((effect) => /(?:=> |return )\(\) => (\{[\s\S]*?\n {4}\}|[^\n]*)/.exec(effect.split(/\n {2}\}, \[|\n\n/)[0])?.[1] ?? '').join('\n')

// Next keeps a page that was left alive, only hidden. A modal still open there takes every click of the page shown instead.
describe('a dialog around the video editor', () => {
  it.each(Object.entries(DIALOGS))('%s is closed when its page is left', (_, { owner, close }) => {
    expect(onLeave(read(owner))).toContain(close)
  })

  it('is on the list above, also a new one', () => {
    const modal = ['(halaman)/video/', '(halaman)/boost/', 'video/[id]/'].flatMap((folder) => readdirSync(APP + folder).filter((name) => name.endsWith('.tsx') && !name.includes('.test.')).map((name) => folder + name))
      .filter((file) => read(file).includes('showModal()'))
    expect(modal.toSorted()).toEqual(Object.keys(DIALOGS).toSorted())
  })
})
