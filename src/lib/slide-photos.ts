/**
 * Which of the owner's photos a slide shows. The writer picks them by their tags (one or more photo ids); they travel
 * with the slide as the first line of its scene (`[foto] id, id`), the way a template slide's headline carries its
 * `[sistem]` line, so every copy, retry and edit of the slide keeps the same photos. Pure.
 */
export const MAX_SLIDE_PHOTOS = 3

export interface GroupPhoto { id: string; tags: string[] }

const MARK = /^\[foto\][ \t]*([^\n]*)(?:\n|$)/i
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi

/** The longest scene the database takes (post_slides, a check of 1–3000). */
const STORED_MAX = 3000

export const composeScene = (scene: string, photoIds: string[]) =>
  (photoIds.length > 0 ? `[foto] ${photoIds.join(', ')}\n${scene}` : scene).slice(0, STORED_MAX)

export function parseScene(stored: string): { scene: string; photoIds: string[] } {
  const mark = MARK.exec(stored)
  return mark
    ? { scene: stored.slice(mark[0].length).trim(), photoIds: [...new Set(mark[1].toLowerCase().match(UUID) ?? [])].slice(0, MAX_SLIDE_PHOTOS) }
    : { scene: stored, photoIds: [] }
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
export function photoScore(tags: string[], scene: string): number {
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

interface PhotoSlide { scene: string; productGroupIds: string[]; photoIds: string[] }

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
  const picks = slides.map((slide) => slide.photoIds.filter((id) => byId.has(id)))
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
    if (picks[index].length === 0) picks[index] = slide.productGroupIds.slice(0, MAX_SLIDE_PHOTOS).flatMap((id) => take(groupOf.get(id)?.photos ?? [], saying[index]))
  })

  // What the post is about: the groups it shows, and those named after the same one ("Rumah Grand", "Interior Grand").
  const used = groups.filter((group) => picks.some((ids) => ids.some((id) => byId.get(id)!.groupId === group.id)))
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
    if (picks[index].length > 0) return
    const named = groups.find((group) => names(slide.scene, group.title))
    const shows = pooled.some((photo) => photoScore(photo.tags, slide.scene) >= SAME) || (hasPlaces && PLACE.test(slide.scene))
    if (named || shows) picks[index] = take(named ? named.photos : pooled, saying[index])
  })

  return slides.map((slide, index) => ({
    ...slide,
    photoIds: picks[index],
    productGroupIds: picks[index].length > 0 ? [...new Set(picks[index].map((id) => byId.get(id)!.groupId))] : [],
  }))
}
