'use client'

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import type { StockItem, VideoErrorCode, VideoMedia } from '@/lib/video/options'

/** The links in the list live an hour: a list older than this is asked again when a panel opens. */
const FRESH_MS = 50 * 60_000

/** Our own sound effects and backgrounds, one list for every panel. `open` is false for who may not use them; the server asks the same switch. */
interface Stock {
  open: boolean
  items: readonly StockItem[] | null
  load: () => void
  /** The one being fetched. */
  taking: string | null
  /** Makes it a file of this account and hands it to `put`. */
  take: (item: StockItem, put: (file: VideoMedia) => void) => Promise<void>
  error: VideoErrorCode | null
}
const StockContext = createContext<Stock>({ open: false, items: null, load: () => {}, taking: null, take: async () => {}, error: null })
export const useStock = () => useContext(StockContext)

export function StockProvider({ open, children }: { open: boolean; children: ReactNode }) {
  const [items, setItems] = useState<readonly StockItem[] | null>(null)
  const [taking, setTaking] = useState<string | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const askedAt = useRef(-FRESH_MS)

  const load = useCallback(() => {
    if (performance.now() - askedAt.current < FRESH_MS) return
    askedAt.current = performance.now()
    videoApi<{ items: StockItem[] }>('stock').then((found) => { setItems(found.items); setError(null) })
      .catch((cause: unknown) => { askedAt.current = -FRESH_MS; setError(errorCode(cause)) })
  }, [])
  const take: Stock['take'] = async ({ id }, put) => {
    setError(null)
    setTaking(id)
    try {
      put((await videoApi<{ media: VideoMedia }>('stock', { method: 'POST', body: { id } })).media)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setTaking(null)
    }
  }
  return <StockContext value={{ open, items, load, taking, take, error }}>{children}</StockContext>
}
