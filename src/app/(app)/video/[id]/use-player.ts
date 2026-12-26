'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { VideoDoc } from '@/lib/video/doc'
import { VideoPlayer, type PlayerAsset, type PlayerState } from '@/lib/video/engine/browser/player'

/** The playhead. Kept outside React state: it moves 30 times a second and only the playhead and the clock follow it. */
export interface Playhead { get(): number; set(ms: number): void; subscribe(listener: () => void): () => void }

function createPlayhead(): Playhead {
  let ms = 0
  const listeners = new Set<() => void>()
  return {
    get: () => ms,
    set: (next) => { if (next !== ms) { ms = next; listeners.forEach((listener) => listener()) } },
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
  }
}
export const usePlayhead = (playhead: Playhead) => useSyncExternalStore(playhead.subscribe, playhead.get, () => 0)

export function usePlayer(canvas: RefObject<HTMLCanvasElement | null>, doc: VideoDoc, assets: Record<string, PlayerAsset>, onError: (assetId: string) => void) {
  const player = useRef<VideoPlayer | null>(null)
  const [state, setState] = useState<PlayerState>('paused')
  const [playhead] = useState(createPlayhead)
  const start = useRef({ doc, assets, onError })
  useEffect(() => { start.current = { doc, assets, onError } })

  useEffect(() => {
    if (!canvas.current) return
    const made = new VideoPlayer({
      canvas: canvas.current, doc: start.current.doc, assets: start.current.assets, scale: 0.5,
      onTime: playhead.set, onState: setState, onError: (assetId) => start.current.onError(assetId),
    })
    player.current = made
    return () => { made.destroy(); player.current = null }
  }, [canvas, playhead])
  useEffect(() => { player.current?.setDoc(doc, assets) }, [doc, assets])

  return useMemo(() => ({
    state, playhead,
    seek: (ms: number) => { void player.current?.seek(ms) },
    pause: () => player.current?.pause(),
    toggle: () => { if (player.current?.playing) player.current.pause(); else void player.current?.play() },
  }), [state, playhead])
}
