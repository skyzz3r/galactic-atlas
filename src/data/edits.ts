/**
 * User amendments to the survey.
 *
 * The shipped planets.json is read-only — it is rebuilt from upstream by
 * `npm run build-data`, which would blow away anything written into it. So edits
 * live in a PATCH LAYER that is merged over the survey at load:
 *
 *   overrides — field patches keyed by planet id
 *   added     — whole planets the user created
 *   deleted   — ids hidden from the map
 *
 * Export writes the MERGED result, so the file you get back is a drop-in
 * replacement for public/data/planets.json.
 *
 * Simpler than the History Map's equivalent on purpose: a planet is a flat
 * record, so there is no geometry to snapshot and no promote dance.
 */
import type { Planet } from '../types.ts'
import { load, set } from './store.ts'

export type EditsDoc = {
  overrides: Record<string, Partial<Planet>>
  added: Planet[]
  deleted: number[]
}

const STORE = 'edits:v1'
const empty = (): EditsDoc => ({ overrides: {}, added: [], deleted: [] })

let doc: EditsDoc = empty()
let loaded = false

/**
 * Bumped on every mutation, and the value React subscribes to.
 *
 * The count of amendments is NOT usable as the snapshot: editing a world the
 * user already added changes a field without changing any count, so the store
 * would report an unchanged value and the panels would keep rendering the old
 * name. A revision changes on every write by construction.
 */
let rev = 0

/** Anything shaped wrong is discarded rather than thrown: a half-written entry
 *  must not take the whole map down on load. */
export function sanitise(raw: unknown): EditsDoc {
  const out = empty()
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Partial<EditsDoc>
  for (const [id, o] of Object.entries(r.overrides ?? {})) {
    if (o && typeof o === 'object') out.overrides[id] = o as Partial<Planet>
  }
  out.added = (Array.isArray(r.added) ? r.added : []).filter(
    (p): p is Planet => !!p && typeof p === 'object' && typeof p.name === 'string',
  )
  out.deleted = (Array.isArray(r.deleted) ? r.deleted : []).filter((n) => Number.isFinite(n))
  return out
}

export async function hydrateEdits(): Promise<EditsDoc> {
  doc = (await load(STORE, sanitise)) ?? empty()
  loaded = true
  return doc
}

export const loadEdits = (): EditsDoc => doc

const listeners = new Set<() => void>()
export function onEditsChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export const revision = () => rev

function commit() {
  rev++
  // Never write back a document we have not read yet: an edit made in the gap
  // before hydration would persist an empty doc over everything the user had.
  if (loaded)
    set(STORE, doc).catch((e) => {
      // A failed write must not drop the edit from the screen too — the
      // in-memory doc stays authoritative and the user still sees their work.
      console.warn('could not persist edits', e)
    })
  for (const fn of listeners) fn()
}

/** The survey with every amendment applied, in stable id order. */
export function merged(base: Planet[]): Planet[] {
  const { overrides, added, deleted } = doc
  if (!Object.keys(overrides).length && !added.length && !deleted.length) return base
  const gone = new Set(deleted)
  const out = base
    .filter((p) => !gone.has(p.id))
    .map((p) => {
      const o = overrides[String(p.id)]
      return o ? { ...p, ...o } : p
    })
  return out.concat(added.filter((p) => !gone.has(p.id)))
}

export function setOverride(id: number, patch: Partial<Planet>) {
  const at = doc.added.findIndex((p) => p.id === id)
  // An added planet is amended directly — there is no original underneath, and
  // routing it through overrides would apply the patch twice. It is REPLACED
  // rather than mutated so downstream identity checks see a changed object.
  if (at >= 0) doc.added[at] = { ...doc.added[at], ...patch }
  else doc.overrides[String(id)] = { ...doc.overrides[String(id)], ...patch }
  commit()
}

export function removePlanet(id: number) {
  const before = doc.added.length
  doc.added = doc.added.filter((p) => p.id !== id)
  // Deleting something the user added removes it outright; there is nothing
  // underneath to keep hiding.
  if (doc.added.length === before && !doc.deleted.includes(id)) doc.deleted.push(id)
  commit()
}

/** Undo a delete, and any field edits with it. */
export function restorePlanet(id: number) {
  doc.deleted = doc.deleted.filter((n) => n !== id)
  delete doc.overrides[String(id)]
  commit()
}

/** Ids of added planets start high so they can never collide with survey ids. */
export const nextId = (base: Planet[]) =>
  Math.max(100000, ...base.map((p) => p.id), ...doc.added.map((p) => p.id)) + 1

export function addPlanet(p: Planet) {
  doc.added.push(p)
  commit()
}

export const editCount = () =>
  Object.keys(doc.overrides).length + doc.added.length + doc.deleted.length

export const isEdited = (id: number) =>
  String(id) in doc.overrides || doc.added.some((p) => p.id === id)

export const exportMerged = (base: Planet[]): string => JSON.stringify(merged(base), null, 2)

export const exportPatch = (): string => JSON.stringify(doc, null, 2)

/**
 * Replace the whole patch layer from a file. Returns the number of amendments,
 * or null when the payload is not a patch document — the caller reports that
 * rather than silently wiping the user's work with an empty object.
 */
export function importPatch(json: string): number | null {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (!('overrides' in raw) && !('added' in raw) && !('deleted' in raw)) return null
  doc = sanitise(raw)
  commit()
  return editCount()
}

export function clearEdits() {
  doc = empty()
  commit()
}
