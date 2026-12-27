'use client'

import { createContext, useContext } from 'react'

/** The Instagram a Reels goes to; `null` while none is connected, so only a draft can be kept, and `undefined` when that could not be read. */
export type InstagramState = { username: string } | null | undefined
export const InstagramContext = createContext<InstagramState>(undefined)
export const useInstagram = () => useContext(InstagramContext)

/** Whether this user may send a Reels to Instagram at all; the server asks the same switch. Without it the file is only downloaded. */
export const MayPublishContext = createContext(false)
export const useMayPublish = () => useContext(MayPublishContext)
