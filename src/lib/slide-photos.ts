import { EDIT_KEPT, editCommand } from './photo-edit-options'

/**
 * Which of the owner's photos a slide shows. The writer picks them by their tags (one or more photo ids); they travel
 * with the slide as the first line of its scene (`[foto] id, id`), the way a template slide's headline carries its
 * `[sistem]` line, so every copy, retry and edit of the slide keeps the same photos. Pure.
 */
export const MAX_SLIDE_PHOTOS = 3

export interface GroupPhoto { id: string; tags: string[] }

const MARK = /^\[foto\][ \t]*([^\n]*)(?:\n|$)/i
/** An asset's id, or ATTACHED_PHOTO. */
const STORED_ID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|\battachment\b/gi

const CHANGE = /^\[ubah\][ \t]*([0-9a-f-]{36}|attachment)[ \t]*([^\n]*)(?:\n|$)/i

/** The longest scene the database takes (post_slides, a check of 1–3000). */
const STORED_MAX = 3000

/** What the AI changes in a photo the owner let it redraw, by the photo's id; a photo without an entry is shown as it is. */
export type PhotoChanges = Record<string, string>

export const composeScene = (scene: string, photoIds: string[], changes: PhotoChanges = {}) =>
  [
    ...(photoIds.length > 0 ? [`[foto] ${photoIds.join(', ')}`] : []),
    ...photoIds.filter((id) => id in changes).map((id) => `[ubah] ${id} ${changes[id].replace(/\s+/g, ' ').trim()}`.trimEnd()),
    scene,
  ].join('\n').slice(0, STORED_MAX)

/** `changes` as the finished slide shows them: the photos in `kept` are still the originals. */
export const shownChanges = (changes: PhotoChanges = {}, kept: readonly string[]): PhotoChanges =>
  Object.fromEntries(Object.entries(changes).map(([id, note]) => [id, kept.includes(id) ? EDIT_KEPT : note]))

export function parseScene(stored: string): { scene: string; photoIds: string[]; photoChanges?: PhotoChanges } {
  const mark = MARK.exec(stored)
  if (!mark) return { scene: stored, photoIds: [] }
  const photoIds = [...new Set(mark[1].toLowerCase().match(STORED_ID) ?? [])].slice(0, MAX_SLIDE_PHOTOS)
  const changes: PhotoChanges = {}
  let rest = stored.slice(mark[0].length)
  for (let line = CHANGE.exec(rest); line; line = CHANGE.exec(rest)) {
    changes[line[1].toLowerCase()] = line[2].trim()
    rest = rest.slice(line[0].length)
  }
  return { scene: rest.trim(), photoIds, ...(Object.keys(changes).length > 0 ? { photoChanges: changes } : {}) }
}

/** The id of the picture the owner attached, where a slide's photos otherwise name assets. */
export const ATTACHED_PHOTO = 'attachment'
export const PHOTO_NOTE_MAX_LENGTH = 300

/** A photo on a slide of a script: shown as it is (`original`), or redrawn by the AI as `note` says (`ai`). */
export interface ScriptPhoto {
  /** An asset's id, or ATTACHED_PHOTO. */
  id: string
  use: 'original' | 'ai'
  note?: string
}

/**
 * The photos a script's slide will show. `by` is who chose them: what the owner chose is never changed by the AI, also
 * when that is no photo at all. A slide without this was never matched: an older script, or a brand without photos.
 */
export interface ScriptPhotos { by: 'owner' | 'auto'; list: ScriptPhoto[] }

const ONE_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

/** A slide's photos as stored or as the browser sent them; what is not a photo is left out. */
export function readScriptPhotos(value: unknown): ScriptPhotos | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { by, list } = value as Record<string, unknown>
  if ((by !== 'owner' && by !== 'auto') || !Array.isArray(list)) return undefined
  const photos = new Map<string, ScriptPhoto>()
  for (const item of list as unknown[]) {
    if (typeof item !== 'object' || item === null) continue
    const raw = item as Record<string, unknown>
    const id = typeof raw.id === 'string' ? raw.id.toLowerCase() : ''
    if ((id !== ATTACHED_PHOTO && !ONE_UUID.test(id)) || photos.has(id)) continue
    const note = typeof raw.note === 'string' ? Array.from(raw.note.replace(/\s+/g, ' ').trim()).slice(0, PHOTO_NOTE_MAX_LENGTH).join('') : ''
    photos.set(id, raw.use === 'ai' ? { id, use: 'ai', ...(note ? { note } : {}) } : { id, use: 'original' })
  }
  return { by, list: [...photos.values()].slice(0, MAX_SLIDE_PHOTOS) }
}

/** Things a photo's tag and a scene name in other words: tags are Indonesian, scenes mostly English. */
const SAME_THING: string[][] = [
  ['kamar mandi', 'toilet', 'wastafel', 'shower', 'bathroom', 'washbasin', 'washroom'],
  ['kamar anak', 'child\'s bedroom', 'child\'s room', 'children\'s bedroom', 'children\'s room', 'kids bedroom', 'kids room', 'kid\'s room', 'kid\'s bedroom', 'nursery'],
  ['kamar tidur', 'tempat tidur', 'bedroom', 'master bedroom', 'bed'],
  ['dapur', 'kitchen', 'pantry'],
  ['ruang makan', 'meja makan', 'dining', 'dining room', 'dining table'],
  ['ruang keluarga', 'ruang santai', 'ruang tv', 'family room', 'living room', 'living area', 'lounge'],
  ['ruang tamu', 'guest room', 'living room'],
  ['ruang kerja', 'meja kerja', 'meja belajar', 'home office', 'workspace', 'study desk', 'work desk', 'laptop'],
  ['fasad', 'tampak depan', 'eksterior', 'facade', 'exterior', 'front of the house', 'house front', 'front view', 'front door', 'roof', 'atap'],
  ['garasi', 'carport', 'garage', 'parkir', 'parked car'],
  ['tangga', 'stairs', 'staircase'],
  ['balkon', 'balcony'],
  ['taman', 'halaman', 'garden', 'yard', 'park'],
  ['kolam renang', 'swimming pool', 'pool'],
  ['loft', 'mezzanine', 'mezanin'],
]

const plain = (text: string) => ` ${text.toLowerCase().replace(/[’‘]/g, '\'').replace(/[^\p{L}\p{N}']+/gu, ' ').trim()} `
const things = (text: string) => new Set(SAME_THING.flatMap((names, index) => (names.some((name) => plain(text).includes(` ${name} `)) ? [index] : [])))
const words = (text: string) => new Set(plain(text).trim().split(' ').filter((word) => word.length >= 4))

/** How well a photo's tags fit what the slide shows; 0 when nothing of it is named. */
export function photoScore(tags: readonly string[], scene: string): number {
  const wanted = things(scene)
  const shown = things(tags.join(' , '))
  const named = words(scene)
  return [...shown].filter((thing) => wanted.has(thing)).length * 10 + [...words(tags.join(' '))].filter((word) => named.has(word)).length
}

/**
 * The best photo for a scene when the slide carries no choice of the writer (an older post, a photo since deleted).
 * Equal ones take turns by slide, so a carousel shows all of them; the main photo opens it.
 */
export function photoForScene<T extends GroupPhoto>(photos: T[], scene: string, turn: number): T | null {
  const scores = photos.map((photo) => photoScore(photo.tags, scene))
  const best = photos.filter((_, index) => scores[index] === Math.max(...scores))
  return best.length > 0 ? best[turn % best.length] : null
}

export interface PhotoGroup { id: string; title: string; photos: GroupPhoto[] }

/** Every photo of the groups under a short code (F1, F2, …) the writers use: a model miscopies a UUID. */
const coded = (groups: PhotoGroup[]) =>
  groups.flatMap((group) => group.photos.map((photo) => ({ ...photo, groupId: group.id }))).map((photo, index) => ({ ...photo, code: `F${index + 1}` }))

/** A group's photos for the writer: `F3 (kamar mandi, wastafel)`. */
export const listPhotos = (groups: PhotoGroup[], groupId: string): { id: string; tag: string }[] =>
  coded(groups).filter((photo) => photo.groupId === groupId).map(({ code, tags }) => ({ id: code, tag: tags.join(', ') || 'tanpa tag' }))

/** The codes of photos a slide already shows. */
export const photoCodes = (groups: PhotoGroup[], photoIds: string[]): string[] =>
  coded(groups).filter((photo) => photoIds.includes(photo.id)).map((photo) => photo.code)

/** The photos a writer picked, by code or id; what it made up is left out (assignPhotos fills in). */
export function readPhotoIds(value: unknown, groups: PhotoGroup[]): string[] {
  const listed = (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string').map((item) => item.trim())
  const photos = coded(groups)
  const ids = listed.flatMap((item) => photos.find((photo) => photo.code === item.toUpperCase() || photo.id === item.toLowerCase())?.id ?? [])
  return [...new Set(ids)].slice(0, MAX_SLIDE_PHOTOS)
}

/** Words every housing or catalog title has: they don't say which house or product it is. */
const COMMON_TITLE_WORDS = new Set(['rumah', 'house', 'home', 'interior', 'eksterior', 'exterior', 'tipe', 'type', 'unit', 'foto', 'photo', 'gambar', 'ruang', 'keluarga', 'kamar',
  'dapur', 'dan', 'and', 'the', 'produk', 'product', 'menu', 'fasad', 'facade', 'taman', 'tampak', 'depan', 'dalam', 'luar', 'orang', 'fasilitas', 'lokasi'])
const ownWords = (title: string) => plain(title).trim().split(' ').filter((word) => word.length >= 3 && !COMMON_TITLE_WORDS.has(word))
const names = (text: string, phrase: string) => plain(text).includes(plain(phrase))
const PLACE = /\b(house|home|townhouse|villa|building|facade|interior|room|rooms|rumah|bangunan|ruangan|ruang|kamar)\b/i
/** The same kind of thing, or one the scene names by a thing of SAME_THING. */
const SAME = 10

interface PhotoSlide {
  scene: string
  productGroupIds: string[]
  photoIds: string[]
  /** Its photos are settled (a script's, or the owner's own choice): they count as used and never change here. */
  fixed?: boolean
}

/**
 * The photos of every slide of a new post, checked in code after the writer picked them. A slide that shows the
 * owner's house, rooms or product always gets one of their photos, so the image model is never left to make one up;
 * a photo comes back only when no other of its kind is left. `text` is what the slide says, without markers.
 */
export function assignPhotos<T extends PhotoSlide>(slides: T[], groups: PhotoGroup[], topic: string, text: (slide: T, index: number) => string): T[] {
  const photos = coded(groups)
  if (photos.length === 0) return slides
  const byId = new Map(photos.map((photo) => [photo.id, photo]))
  const groupOf = new Map(groups.map((group) => [group.id, group]))
  const picks = slides.map((slide) => (slide.fixed ? slide.photoIds : slide.photoIds.filter((id) => byId.has(id))))
  const saying = slides.map((slide, index) => `${slide.scene} ${text(slide, index)}`)
  const uses = new Map<string, number>()
  for (const id of picks.flat()) uses.set(id, (uses.get(id) ?? 0) + 1)
  const take = (from: GroupPhoto[], scene: string): string[] => {
    const showing = (what: string) => from.filter((photo) => photoScore(photo.tags, what) >= SAME)
    // A photo used already still beats one of another room, and the front of the house beats a wrong room.
    const fitting = [showing(scene), things(scene).size > 0 ? showing('fasad') : [], from].find((list) => list.length > 0) ?? []
    const fewest = Math.min(...fitting.map((photo) => uses.get(photo.id) ?? 0))
    const fresh = fitting.filter((photo) => (uses.get(photo.id) ?? 0) === fewest)
    const photo = photoForScene(fresh, scene, 0)
    if (!photo) return []
    uses.set(photo.id, (uses.get(photo.id) ?? 0) + 1)
    return [photo.id]
  }

  // The same photo on two slides, while another one of the same thing is unused.
  picks.forEach((ids, index) => ids.forEach((id, at) => {
    if (slides[index].fixed) return
    if ((uses.get(id) ?? 0) < 2 || !picks.slice(0, index).some((earlier) => earlier.includes(id))) return
    const photo = byId.get(id)!
    const other = photos.filter((item) => item.groupId === photo.groupId && !uses.get(item.id) && photoScore(item.tags, photo.tags.join(' , ')) >= SAME)
    const swap = photoForScene(other, saying[index], 0)
    if (!swap) return
    uses.set(id, uses.get(id)! - 1)
    uses.set(swap.id, 1)
    ids[at] = swap.id
  }))

  // A slide with a product but no photo of it.
  slides.forEach((slide, index) => {
    if (!slide.fixed && picks[index].length === 0) picks[index] = slide.productGroupIds.slice(0, MAX_SLIDE_PHOTOS).flatMap((id) => take(groupOf.get(id)?.photos ?? [], saying[index]))
  })

  // What the post is about: the groups it shows, and those named after the same one ("Rumah Grand", "Interior Grand").
  const used = groups.filter((group) => picks.some((ids) => ids.some((id) => byId.get(id)?.groupId === group.id)))
  const main = used.length > 0 ? used : groups.filter((group) => ownWords(group.title).some((word) => names(topic, word)))
  const kin = new Set(main.flatMap((group) => ownWords(group.title)))
  const total = (group: PhotoGroup) => saying.reduce((sum, scene) => sum + Math.max(0, ...group.photos.map((photo) => photoScore(photo.tags, scene))), 0)
  const likely = [...groups].sort((one, other) => total(other) - total(one))[0]
  const pool = main.length > 0
    ? groups.filter((group) => main.includes(group) || ownWords(group.title).some((word) => kin.has(word)))
    : total(likely) >= SAME ? [likely] : []
  const pooled = pool.flatMap((group) => group.photos)
  const hasPlaces = pooled.some((photo) => photoScore(photo.tags, photo.tags.join(' , ')) >= SAME)
  slides.forEach((slide, index) => {
    if (slides[index].fixed || picks[index].length > 0) return
    const named = groups.find((group) => names(slide.scene, group.title))
    const shows = pooled.some((photo) => photoScore(photo.tags, slide.scene) >= SAME) || (hasPlaces && PLACE.test(slide.scene))
    if (named || shows) picks[index] = take(named ? named.photos : pooled, saying[index])
  })

  return slides.map((slide, index) => ({
    ...slide,
    photoIds: picks[index],
    // A photo outside every group has none, so a slide may have photos without a group.
    productGroupIds: [...new Set(picks[index].flatMap((id) => byId.get(id)?.groupId ?? []))],
  }))
}

interface MatchableSlide { title: string; body: string; visual?: string; photos?: ScriptPhotos }

/**
 * The photos of a script's slides, checked and filled in by assignPhotos: no AI request of its own. A photo once on a
 * slide stays there, whoever chose it and however the text changes (owner's team, 2 Jan 2027: it never swaps by itself);
 * one that fits better is only offered (betterPhoto).
 * - `written`: the slides come from the writer, so their automatic photos are its picks, to be checked, and a slide it
 *   left without one has none. Without it a slide nothing fits stays unmatched, for the planner to choose later.
 */
export function matchScriptPhotos<T extends MatchableSlide>(slides: T[], groups: PhotoGroup[], topic: string, { written = false }: { written?: boolean } = {}): T[] {
  if (groups.every((group) => group.photos.length === 0)) return slides
  const shows = (slide: T) => slide.photos?.list.some((photo) => photo.id === ATTACHED_PHOTO) ?? false
  const open = (slide: T) => !slide.photos || (written && slide.photos.by === 'auto' && !shows(slide))
  const matched = assignPhotos(
    slides.map((slide) => ({
      scene: slide.visual ?? '',
      productGroupIds: [],
      photoIds: slide.photos?.list.map((photo) => photo.id) ?? [],
      fixed: !open(slide),
    })),
    groups,
    topic,
    (_, index) => `${slides[index].title} ${slides[index].body}`,
  )
  return slides.map((slide, index) => {
    if (!open(slide)) return slide
    const { photoIds } = matched[index]
    if (photoIds.length === 0 && !written) return slide
    return { ...slide, photos: { by: 'auto' as const, list: photoIds.map((id) => ({ id, use: 'original' as const })) } }
  })
}

/** A photo of the library as fillPhotoPlaces reads it: its tags and the name of its group say what it shows. */
export interface LibraryPhoto { id: string; tags: readonly string[]; title: string | null }

/**
 * A slide whose design shows more photos than were chosen for it automatically takes the next ones from the library:
 * those closest to the topic and the photo it has, not to the slide's words, so typing never swaps them. What the owner
 * chose stays as it is; its photos are repeated in the design (spreadPhotos).
 */
export function fillPhotoPlaces<T extends { photos?: ScriptPhotos }>(slides: T[], places: readonly (number | undefined)[], library: readonly LibraryPhoto[], topic: string): T[] {
  const says = (photo: LibraryPhoto) => [...photo.tags, photo.title ?? '']
  const used = new Set(slides.flatMap((slide) => slide.photos?.list.map((photo) => photo.id) ?? []))
  return slides.map((slide, index) => {
    const list = slide.photos?.list ?? []
    const open = Math.min(MAX_SLIDE_PHOTOS, places[index] ?? 0) - list.length
    if (slide.photos?.by !== 'auto' || list.length === 0 || open < 1) return slide
    const shown = `${topic} ${library.filter((photo) => list.some((item) => item.id === photo.id)).flatMap(says).join(' ')}`
    const more = library.filter((photo) => !used.has(photo.id))
      .map((photo) => ({ id: photo.id, fit: photoScore(says(photo), shown) }))
      .filter((photo) => photo.fit > 0).sort((one, other) => other.fit - one.fit).slice(0, open)
    more.forEach((photo) => used.add(photo.id))
    return more.length === 0 ? slide : { ...slide, photos: { ...slide.photos, list: [...list, ...more.map(({ id }) => ({ id, use: 'original' as const }))] } }
  })
}

/** What a slide says and shows, for choosing its photo. */
export const slideSays = (slide: MatchableSlide) => `${slide.visual ?? ''} ${slide.title} ${slide.body}`

/** Photos by how well they fit a slide, best first, with the fit: its tags and the name of its group count. */
export function rankPhotos(slide: MatchableSlide, groups: PhotoGroup[]): { id: string; fit: number }[] {
  return groups
    .flatMap((group) => group.photos.map((photo) => ({ id: photo.id, fit: photoScore([...photo.tags, group.title], slideSays(slide)) })))
    .sort((one, other) => other.fit - one.fit)
}

/** Two words in common, for a slide that is drawn now: one alone ("kopi") is in every photo of a coffee shop. */
const WORTH_OFFERING = 2

/** A photo that fits a slide's new text better than its automatic one and is on no slide yet; null for an owner's pick. */
export function betterPhoto(slide: MatchableSlide, groups: PhotoGroup[], used: ReadonlySet<string>): string | null {
  const { photos } = slide
  if (!photos || photos.by === 'owner' || photos.list.some((photo) => photo.id === ATTACHED_PHOTO)) return null
  const ranked = rankPhotos(slide, groups)
  const now = Math.max(0, ...ranked.filter((photo) => photos.list.some((item) => item.id === photo.id)).map((photo) => photo.fit))
  const best = ranked.find((photo) => !used.has(photo.id))
  return best && best.fit >= (photos.list.length > 0 ? now + 1 : WORTH_OFFERING) ? best.id : null
}

/** Without its automatic photos, for a script that was rewritten as a whole: they are chosen again from the new text. */
export const openAutoPhotos = <T extends { photos?: ScriptPhotos }>(slides: T[]): T[] =>
  slides.map((slide) => (slide.photos?.by === 'auto' && slide.photos.list.every((photo) => photo.id !== ATTACHED_PHOTO) ? { ...slide, photos: undefined } : slide))

/**
 * The owner's own choices on a script that was written anew: each goes to the slide with the same title, else to the
 * one in the same place of the carousel (cover to cover, last to last), so none is lost while there is room.
 */
export function carryOwnerPhotos<T extends MatchableSlide>(before: MatchableSlide[], after: T[]): T[] {
  const kept = new Map<number, ScriptPhoto[]>()
  before.forEach((slide, index) => {
    if (slide.photos?.by !== 'owner' || after.length === 0) return
    const same = after.findIndex((other) => other.title === slide.title)
    const place = before.length > 1 ? Math.round((index * (after.length - 1)) / (before.length - 1)) : 0
    // A slide the owner emptied stays empty only as the same slide: in another text it says nothing.
    if (slide.photos.list.length === 0 && same < 0) return
    const at = same >= 0 ? same : place
    const list = [...(kept.get(at) ?? []), ...slide.photos.list]
    kept.set(at, list.filter((photo, position) => list.findIndex((other) => other.id === photo.id) === position).slice(0, MAX_SLIDE_PHOTOS))
  })
  return after.map((slide, index) => (kept.has(index) ? { ...slide, photos: { by: 'owner' as const, list: kept.get(index)! } } : slide))
}

/** A script slide's photos for its image: which ones to place, and what the AI changes in them. */
export function slidePhotoPlan(photos: ScriptPhotos): { photoIds: string[]; photoChanges?: PhotoChanges } {
  const changes = Object.fromEntries(photos.list.flatMap((photo) => (photo.use === 'ai' ? [[photo.id, photo.note ?? '']] : [])))
  return { photoIds: photos.list.map((photo) => photo.id), ...(Object.keys(changes).length > 0 ? { photoChanges: changes } : {}) }
}

/** assignPhotos for the slides of a script: the photos settled on it win over what the planner chose. */
export function assignScriptPhotos<T extends PhotoSlide>(slides: T[], script: { photos?: ScriptPhotos }[] | null, groups: PhotoGroup[], topic: string, text: (slide: T, index: number) => string): T[] {
  const fixed = (index: number) => script?.[index]?.photos
  const planned = slides.map((slide, index): T => {
    const photos = fixed(index)
    return photos ? { ...slide, ...slidePhotoPlan(photos), fixed: true } : slide
  })
  return assignPhotos(planned, groups, topic, text).map((slide) => {
    const plain = { ...slide }
    delete plain.fixed
    return plain
  })
}

/** What the planner has to know about the photos settled on a script's slide, so its scene shows the same thing. */
export function describeSettledPhotos(photos: ScriptPhotos | undefined, groups: PhotoGroup[]): string {
  if (!photos) return ''
  if (photos.list.length === 0) return 'Slide ini tanpa foto asli: photoIds [] dan gambarnya tidak menampilkan produk, bangunan, atau ruangan milik brand.'
  const named = photos.list.map((photo) => {
    const what = photo.id === ATTACHED_PHOTO ? 'gambar terlampir dari owner' : photoCodes(groups, [photo.id])[0] ?? 'foto pilihan owner'
    return photo.use === 'ai' ? `${what} (diubah AI: ${photo.note ? editCommand(photo.note) || 'latarnya diganti' : 'dirapikan'})` : what
  })
  return `Foto slide ini sudah ditetapkan: ${named.join(', ')}. Gambarnya menunjukkan foto itu; jangan memilih foto lain.`
}

/** A picture the owner wants shown, on the first slide the owner left open when no slide has it yet. */
export function placeAttachedPhoto<T extends { photos?: ScriptPhotos }>(slides: T[]): T[] {
  if (slides.some((slide) => slide.photos?.list.some((photo) => photo.id === ATTACHED_PHOTO))) return slides
  const open = slides.findIndex((slide) => slide.photos?.by !== 'owner')
  return slides.map((slide, index) => (index === open ? { ...slide, photos: { by: 'auto' as const, list: [{ id: ATTACHED_PHOTO, use: 'original' as const }] } } : slide))
}

/** The cards once the owner said what the attached picture is for: shown it has its slide, else no slide names it. */
export function withAttachment<T extends { photos?: ScriptPhotos }>(slides: T[], shown: boolean): T[] {
  if (shown) return placeAttachedPhoto(slides)
  if (!slides.some((slide) => slide.photos?.list.some((photo) => photo.id === ATTACHED_PHOTO))) return slides
  return slides.map((slide) => {
    const list = slide.photos?.list.filter((photo) => photo.id !== ATTACHED_PHOTO)
    return list && slide.photos && list.length < slide.photos.list.length ? { ...slide, photos: { ...slide.photos, list } } : slide
  })
}

/**
 * A script's automatic photos against what may be used now: only those of `groups` (the product the owner picked for
 * this post; none for "Tanpa"), and only photos that still exist. The owner's own choices are left alone. A slide
 * that loses its photo is open again for the planner.
 */
export function usablePhotos<T extends { photos?: ScriptPhotos }>(script: T[], groups: PhotoGroup[]): T[] {
  const known = new Set([ATTACHED_PHOTO, ...groups.flatMap((group) => group.photos.map((photo) => photo.id))])
  return script.map((slide) => {
    if (slide.photos?.by !== 'auto' || slide.photos.list.every((photo) => known.has(photo.id))) return slide
    const list = slide.photos.list.filter((photo) => known.has(photo.id))
    return { ...slide, photos: list.length > 0 ? { by: 'auto' as const, list } : undefined }
  })
}
