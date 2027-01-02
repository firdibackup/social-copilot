import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { Asset } from '@/lib/assets'
import { editAllowed, type PhotoEditGroup } from '@/lib/photo-edit-options'
import type { ScriptSlide } from '@/lib/script-options'
import { ATTACHED_PHOTO, betterPhoto, fillPhotoPlaces, MAX_SLIDE_PHOTOS, slideSays, type ScriptPhoto, type ScriptPhotos } from '@/lib/slide-photos'
import { libraryGroups, photoName, settlePhotos, withShownPhotos } from './slide-photo-options'

interface SlidePhotosInput {
  /** The slides on the screen; null while there are none to check. */
  slides: ScriptSlide[] | null
  onChange: (slides: ScriptSlide[]) => void
  topic: string
  /** Another one when the script was written anew: from then on a changed text may get an offer. */
  writing: string
  library: Asset[]
  /** The library was read at least once. */
  ready: boolean
  /** Reads the library again, with these photos in it if they still exist; false when it could not be read. */
  onLoad: (ids: string[]) => Promise<boolean>
  /** The image attached to this content, for a slide that shows it. */
  attachment: { image: string | null; reading: boolean }
  /** The attached picture was put in Aset. */
  onSaved: (assets: Asset[]) => void
  /** How many photos the chosen template has room for, per slide; null when the AI lays the slides out. */
  places: (number | undefined)[] | null
  /** What the AI may change in a photo; none hides "Ubah dengan AI". */
  edits: readonly PhotoEditGroup[]
}

const ids = (photos: ScriptPhotos | undefined) => photos?.list.map((photo) => photo.id) ?? []
const original = (id: string): ScriptPhoto => ({ id, use: 'original' })

/** The photo of every slide of a script: what each card shows, and what the owner can do with it. No AI call. */
export function useSlidePhotos({ slides, onChange, topic, writing, library, ready, onLoad, attachment, onSaved, places, edits }: SlidePhotosInput) {
  const groups = useMemo(() => libraryGroups(library), [library])
  const byId = useMemo(() => new Map(library.map((asset) => [asset.id, asset])), [library])
  const matched = useMemo(() => (slides && ready ? withShownPhotos(slides, groups, topic) : slides), [slides, ready, groups, topic])
  const shown = matched && ready && places
    ? fillPhotoPlaces(matched, places, library.filter((asset) => asset.origin !== 'ai' && asset.isActive && asset.group?.category !== 'logo')
      .map((asset) => ({ id: asset.id, tags: asset.tags, title: asset.group?.title ?? null })), topic)
    : matched
  /** Keeps a change on the cards. The photos the template's extra places took go with the template, not with the script. */
  const change = (next: ScriptSlide[]) => {
    const kept = new Map(shown?.map((slide, index) => [slide.photos, matched?.[index]?.photos]))
    onChange(next.map((slide) => (kept.has(slide.photos) ? { ...slide, photos: kept.get(slide.photos) } : slide)))
  }

  // A photo that is not among the newest ones is asked for once; only then does a missing one count as deleted.
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set())
  const named = [...new Set((slides ?? []).flatMap((slide) => ids(slide.photos)))].filter((id) => id !== ATTACHED_PHOTO)
  const unknown = ready ? named.filter((id) => !byId.has(id) && !asked.has(id)).join() : ''
  const load = useEffectEvent(() => {
    void onLoad(named).then((read) => { if (read) setAsked((before) => new Set([...before, ...named])) })
  })
  const open = slides !== null
  useEffect(() => {
    if (open) load()
  }, [open, unknown])

  // The texts the photos were chosen for: a slide that says something else since may be offered a better one.
  const [chosen, setChosen] = useState<{ writing: string; texts: ReadonlySet<string> } | null>(null)
  if (slides && chosen?.writing !== writing) setChosen({ writing, texts: new Set(slides.map(slideSays)) })

  const [picking, setPicking] = useState<{ index: number; replace: string | null } | null>(null)
  const [last, setLast] = useState<{ did: 'put' | 'remove' | 'edit' | 'original'; index: number; before: ScriptPhotos; after: string } | null>(null)

  const put = (index: number, list: ScriptPhoto[]) => {
    if (!shown) return
    change(shown.map((slide, at) => (at === index ? { ...slide, photos: { by: 'owner', list } } : slide)))
  }
  const settleText = (index: number) => {
    const slide = shown?.[index]
    if (slide && chosen) setChosen({ ...chosen, texts: new Set([...chosen.texts, slideSays(slide)]) })
  }
  const allowed = (photos: ScriptPhotos | undefined) =>
    photos && { ...photos, list: photos.list.map((photo) => (photo.use === 'ai' && !editAllowed(photo.note ?? '', edits) ? original(photo.id) : photo)) }
  const stored = (index: number) => matched?.[index]?.photos ?? { by: 'auto', list: [] } satisfies ScriptPhotos
  const used = new Set((shown ?? []).flatMap((slide) => ids(slide.photos)))

  return {
    /** The slides with their photos, for every change made on the cards. */
    slides: shown,
    change,
    ready,
    photo: (id: string) => byId.get(id) ?? null,
    name: (asset: Asset) => photoName(asset, groups),
    isDeleted: (id: string) => (id === ATTACHED_PHOTO ? attachment.image === null && !attachment.reading : ready && !byId.has(id) && asked.has(id)),
    attachment: attachment.image,
    library,
    groups,
    onSaved,
    room: (index: number) => Math.min(MAX_SLIDE_PHOTOS, places?.[index] ?? MAX_SLIDE_PHOTOS),
    offer: (index: number): Asset | null => {
      const slide = shown?.[index]
      if (!slide || !ready || !chosen || chosen.texts.has(slideSays(slide)) || places?.[index] === 0) return null
      return byId.get(betterPhoto(slide, groups, used) ?? '') ?? null
    },
    takeOffer: (index: number, id: string) => {
      const before = shown?.[index]?.photos
      if (!shown || !before) return
      // Still the automatic choice: the next change of the text may offer another.
      const photos: ScriptPhotos = { by: 'auto', list: [original(id)] }
      setLast({ did: 'put', index, before: stored(index), after: JSON.stringify(photos) })
      settleText(index)
      change(shown.map((slide, at) => (at === index ? { ...slide, photos } : slide)))
    },
    /** The offer is turned down; another change of this text may bring the next one. */
    keep: (index: number) => settleText(index),
    pick: (index: number, replace: string | null = null) => setPicking({ index, replace }),
    remove: (index: number, id: string) => {
      const before = shown?.[index]?.photos
      if (!before) return
      const list = before.list.filter((photo) => photo.id !== id)
      setLast({ did: 'remove', index, before: stored(index), after: JSON.stringify({ by: 'owner', list }) })
      put(index, list)
    },
    /** What the AI may change in this photo; none in a finished slide, a logo, or where the photo is placed as it is. */
    edits: (id: string): readonly PhotoEditGroup[] => {
      const asset = byId.get(id)
      return id === ATTACHED_PHOTO || (asset && asset.origin !== 'ai' && asset.group?.category !== 'logo') ? edits : []
    },
    /** The change the AI makes in a photo; null puts the original back. */
    edit: (index: number, id: string, note: string | null) => {
      const before = shown?.[index]?.photos
      if (!before) return
      const list = before.list.map((photo): ScriptPhoto => (photo.id !== id ? photo : note === null ? original(id) : { id, use: 'ai', note }))
      setLast({ did: note === null ? 'original' : 'edit', index, before: stored(index), after: JSON.stringify({ by: 'owner', list }) })
      put(index, list)
    },
    /**
     * A photo called by name, with what else changed on that slide. It joins the owner's own ones while the slide has
     * room, and takes the place of an automatic one.
     */
    call: (index: number, id: string, patch: Partial<ScriptSlide> = {}) => {
      const before = shown?.[index]?.photos
      if (!shown || !before) return
      const room = Math.max(1, Math.min(MAX_SLIDE_PHOTOS, places?.[index] ?? MAX_SLIDE_PHOTOS))
      const here = before.list.some((photo) => photo.id === id)
      const kept = before.by === 'auto' ? [] : before.list.slice(0, room - 1)
      const photos: ScriptPhotos = here ? before : { by: 'owner', list: [...kept, original(id)] }
      setLast(here ? null : { did: 'put', index, before: stored(index), after: JSON.stringify(photos) })
      change(shown.map((slide, at) => (at === index ? { ...slide, ...patch, photos } : slide)))
    },
    /** The last photo taken off this slide, or exchanged on it, can still come back. */
    undo: (index: number): { did: 'put' | 'remove' | 'edit' | 'original'; first: boolean; run: () => void } | null => {
      if (!shown || last?.index !== index || JSON.stringify(matched?.[index]?.photos) !== last.after) return null
      return {
        did: last.did,
        first: last.before.list.length === 0,
        run: () => {
          setLast(null)
          change(shown.map((slide, at) => (at === index ? { ...slide, photos: last.before } : slide)))
        },
      }
    },
    picker: {
      picking,
      slide: picking ? shown?.[picking.index] ?? null : null,
      groups,
      close: () => setPicking(null),
      /** The first other slide that shows this photo, as the owner counts them. */
      usedOn: (id: string): number | null => (shown?.findIndex((other, at) => at !== picking?.index && other.photos?.list.some((photo) => photo.id === id)) ?? -1) + 1 || null,
      choose: (id: string) => {
        if (!picking || !shown) return
        const list = shown[picking.index].photos?.list ?? []
        setLast(null)
        setPicking(null)
        if (list.some((photo) => photo.id === id)) return
        put(picking.index, picking.replace === null ? [...list, original(id)].slice(0, MAX_SLIDE_PHOTOS) : list.map((photo) => (photo.id === picking.replace ? original(id) : photo)))
      },
    },
    /** `script` is what is sent of these slides, blank ones left out by `keep`. */
    settle: (script: ScriptSlide[], keep: (slide: ScriptSlide) => boolean): ScriptSlide[] => {
      const same = shown?.filter(keep)
      // A change the AI won't make here (a template places the photo as it is) is not sent as if it would.
      const seen = same?.length === script.length ? script.map((slide, index) => ({ ...slide, photos: allowed(same[index].photos) })) : script
      return ready ? settlePhotos(seen, (id) => (id === ATTACHED_PHOTO ? attachment.image !== null : byId.has(id) || !asked.has(id))) : seen
    },
  }
}

export type SlidePhotos = ReturnType<typeof useSlidePhotos>
