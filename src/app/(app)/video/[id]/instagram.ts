'use client'

import { createContext, useContext } from 'react'
import type { BrandTint } from '@/lib/template-brand'
import type { CoverOwner } from '@/lib/video/cover-design'

/** The Instagram a Reels goes to; `null` while none is connected, so only a draft can be kept, and `undefined` when that could not be read. */
export type InstagramState = { username: string } | null | undefined
export const InstagramContext = createContext<InstagramState>(undefined)
export const useInstagram = () => useContext(InstagramContext)

/** Whether this user may send a Reels to Instagram at all; the server asks the same switch. Without it the file is only downloaded. */
export const MayPublishContext = createContext(false)
export const useMayPublish = () => useContext(MayPublishContext)

/** Whose name and colours a cover carries; `tint` is null without colours in the brand kit. */
export type CoverOwnerLook = CoverOwner & { tint: BrandTint | null }
export const CoverOwnerContext = createContext<CoverOwnerLook>({ handle: '', brand: '', tint: null })
export const useCoverOwner = () => useContext(CoverOwnerContext)
