/**
 * Seleksi banyak lapisan: the pure rules behind Shift+click, the marquee and ⌘A, and what a selection of several
 * layers can do together (move, nudge, delete, duplicate). One layer keeps the single-selection code paths.
 */
import { clampBox, LAYER_LIMITS, newLayerId, type Layer, type LayerDoc } from '@/lib/layer-doc'

export interface Rect { x: number; y: number; w: number; h: number }

/** The upright box around a layer as it is drawn, rotation included. */
export function layerBounds(layer: Pick<Layer, 'x' | 'y' | 'w' | 'h' | 'rotation'>): Rect {
  const angle = (layer.rotation ?? 0) * Math.PI / 180
  const w = Math.abs(layer.w * Math.cos(angle)) + Math.abs(layer.h * Math.sin(angle))
  const h = Math.abs(layer.w * Math.sin(angle)) + Math.abs(layer.h * Math.cos(angle))
  return { x: layer.x + (layer.w - w) / 2, y: layer.y + (layer.h - h) / 2, w, h }
}

/** The rect between two corners, whichever way it was dragged. */
export const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })

const touches = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

/** What a selection may hold: layers that are shown and not locked, as in Canva. */
export const selectable = (layer: Layer) => !layer.hidden && !layer.locked

/** The marquee's layers: every selectable one its rect touches, bottom to top. */
export function layersInRect(layers: Layer[], rect: Rect): string[] {
  return layers.filter((layer) => selectable(layer) && touches(layerBounds(layer), rect)).map((layer) => layer.id)
}

/** ⌘A: every selectable layer. */
export const allSelectable = (doc: LayerDoc): string[] => doc.layers.filter(selectable).map((layer) => layer.id)

/** Shift+click: in if it was out, out if it was in; the order is the order of selecting, the last one leads. */
export const toggleSelection = (selection: string[], id: string): string[] =>
  selection.includes(id) ? selection.filter((item) => item !== id) : [...selection, id]

/** `ids` without repeats and without layers that are gone, hidden or locked. */
export function cleanSelection(doc: LayerDoc, ids: string[]): string[] {
  const allowed = new Set(allSelectable(doc))
  return [...new Set(ids)].filter((id) => allowed.has(id))
}

export function groupForLayer(doc: LayerDoc, id: string): string[] {
  const groupId = doc.layers.find((layer) => layer.id === id && selectable(layer))?.groupId
  return groupId ? doc.layers.filter((layer) => layer.groupId === groupId && selectable(layer)).map((layer) => layer.id) : []
}

export function selectedGroup(doc: LayerDoc, ids: string[]): string | undefined {
  const picked = cleanSelection(doc, ids)
  if (picked.length < 2) return undefined
  const group = groupForLayer(doc, picked[0])
  if (group.length !== picked.length || !group.every((id) => picked.includes(id))) return undefined
  return doc.layers.find((layer) => layer.id === picked[0])?.groupId
}

/** Keep the original paint order, including unselected layers between group members. */
export function groupLayers(doc: LayerDoc, ids: string[]): LayerDoc {
  const picked = new Set(cleanSelection(doc, ids.flatMap((id) => [id, ...groupForLayer(doc, id)])))
  if (picked.size < 2 || selectedGroup(doc, [...picked])) return doc
  const groupId = crypto.randomUUID()
  return { ...doc, layers: doc.layers.map((layer) => picked.has(layer.id) ? { ...layer, groupId } : layer) }
}

export function ungroupLayers(doc: LayerDoc, groupId: string): LayerDoc {
  return { ...doc, layers: doc.layers.map((layer) => {
    if (layer.groupId !== groupId) return layer
    const copy = { ...layer }
    delete copy.groupId
    return copy
  }) }
}

/** The box around several layers, or null for none. */
export function selectionBounds(layers: Layer[]): Rect | null {
  if (layers.length === 0) return null
  const boxes = layers.map(layerBounds)
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
}

export type LayerAlignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
const ALIGNMENT = {
  left: ['x', 'w', 0], center: ['x', 'w', 0.5], right: ['x', 'w', 1],
  top: ['y', 'h', 0], middle: ['y', 'h', 0.5], bottom: ['y', 'h', 1],
} as const

/** Match the visible edge or center to the page (one layer) or the selection (several). */
export function alignLayers(doc: LayerDoc, ids: string[], alignment: LayerAlignment): LayerDoc {
  const picked = new Set(cleanSelection(doc, ids))
  const layers = doc.layers.filter((layer) => picked.has(layer.id))
  if (layers.length === 0) return doc
  const [axis, size, fraction] = ALIGNMENT[alignment]
  const bounds = selectionBounds(layers)
  if (!bounds) return doc
  if (selectedGroup(doc, ids)) {
    const target = (axis === 'x' ? doc.width : doc.height) * fraction
    const delta = target - (bounds[axis] + bounds[size] * fraction)
    return moveLayers(doc, [...picked], axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
  }
  const alignmentBounds = layers.length === 1 ? { x: 0, y: 0, w: doc.width, h: doc.height } : bounds
  const target = alignmentBounds[axis] + alignmentBounds[size] * fraction
  const units = new Map<string, Layer[]>()
  for (const layer of layers) {
    const key = layer.groupId ? `group:${layer.groupId}` : layer.id
    const members = units.get(key) ?? []
    members.push(layer)
    units.set(key, members)
  }
  let aligned = doc
  for (const members of units.values()) {
    const box = selectionBounds(members)
    if (!box) continue
    const delta = target - (box[axis] + box[size] * fraction)
    if (Math.abs(delta) < 0.000001) continue
    aligned = moveLayers(aligned, members.map((layer) => layer.id), axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
  }
  return aligned
}

/** Keep the first and last layers in place and equalize the space between visible edges. */
export function distributeLayers(doc: LayerDoc, ids: string[], axis: 'x' | 'y'): LayerDoc {
  const picked = new Set(cleanSelection(doc, ids))
  if (picked.size < 3) return doc
  const size = axis === 'x' ? 'w' : 'h'
  const ordered = doc.layers.filter((layer) => picked.has(layer.id))
    .map((layer) => ({ layer, box: layerBounds(layer) }))
    .sort((a, b) => a.box[axis] - b.box[axis])
  const first = ordered[0].box
  const last = ordered[ordered.length - 1].box
  const occupied = ordered.reduce((sum, { box }) => sum + box[size], 0)
  const gap = (last[axis] + last[size] - first[axis] - occupied) / (ordered.length - 1)
  let edge = first[axis] + first[size] + gap
  const targets = new Map<string, number>()
  for (const { layer, box } of ordered.slice(1, -1)) {
    targets.set(layer.id, layer[axis] + edge - box[axis])
    edge += box[size] + gap
  }
  return positionLayers(doc, targets, axis)
}

function positionLayers(doc: LayerDoc, targets: Map<string, number>, axis: 'x' | 'y'): LayerDoc {
  let changed = false
  const layers = doc.layers.map((layer) => {
    const target = targets.get(layer.id)
    if (target === undefined || Math.abs(layer[axis] - target) < 0.000001) return layer
    // Preserve the other coordinate, including in older docs with a layer partly off the canvas.
    const next = clampBox({ ...layer, [axis]: target }, doc)[axis]
    if (next === layer[axis]) return layer
    changed = true
    return { ...layer, [axis]: next }
  })
  return changed ? { ...doc, layers } : doc
}

/**
 * Every selected layer moved by the same (dx, dy), so they keep their places relative to each other. The move stops
 * short where one of them would leave the canvas (clampBox): the delta all of them can take is used for all.
 */
export function moveLayers(doc: LayerDoc, ids: string[], dx: number, dy: number): LayerDoc {
  const picked = new Set(cleanSelection(doc, ids))
  const moving = doc.layers.filter((layer) => picked.has(layer.id))
  if (moving.length === 0 || (dx === 0 && dy === 0)) return doc
  // The smallest move any one layer allows, per axis.
  let mx = dx
  let my = dy
  for (const layer of moving) {
    const clamped = clampBox({ ...layer, x: layer.x + dx, y: layer.y + dy }, doc)
    const ax = clamped.x - layer.x
    const ay = clamped.y - layer.y
    if (Math.abs(ax) < Math.abs(mx)) mx = ax
    if (Math.abs(ay) < Math.abs(my)) my = ay
  }
  return { ...doc, layers: doc.layers.map((layer) => (picked.has(layer.id) ? { ...layer, x: layer.x + mx, y: layer.y + my } : layer)) }
}

export function removeLayers(doc: LayerDoc, ids: string[]): LayerDoc {
  const picked = new Set(cleanSelection(doc, ids))
  return picked.size === 0 ? doc : { ...doc, layers: doc.layers.filter((layer) => !picked.has(layer.id)) }
}

/**
 * A copy of every selected layer, 20 px down and right, each right above its source so the stacking order holds.
 * As many as still fit under the layer limit, lowest first. Returns the new ids, to select them.
 */
export function duplicateLayers(doc: LayerDoc, ids: string[]): { doc: LayerDoc; ids: string[] } {
  const picked = new Set(cleanSelection(doc, ids))
  const layers: Layer[] = []
  const made: Layer[] = []
  const groupCopies = new Map<string, string>()
  for (const layer of doc.layers) {
    layers.push(layer)
    if (!picked.has(layer.id) || doc.layers.length + made.length >= LAYER_LIMITS.layers) continue
    const copy = clampBox({ ...layer, id: newLayerId({ ...doc, layers: [...doc.layers, ...made] }), x: layer.x + 20, y: layer.y + 20 }, doc) as Layer
    if (layer.groupId) {
      const copyGroup = groupCopies.get(layer.groupId) ?? crypto.randomUUID()
      groupCopies.set(layer.groupId, copyGroup)
      copy.groupId = copyGroup
    }
    layers.push(copy)
    made.push(copy)
  }
  for (const copy of made) {
    if (copy.groupId && !made.some((peer) => peer !== copy && peer.groupId === copy.groupId)) delete copy.groupId
  }
  return { doc: made.length ? { ...doc, layers } : doc, ids: made.map((layer) => layer.id) }
}
