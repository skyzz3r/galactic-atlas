/**
 * Turn what the readers saw into ground truth the assigner can use.
 *
 * The readers work in each tile's own numbering — "marker 3 in cell M-10" —
 * because that is what is drawn on the tile they were shown. The assigner works
 * in global marker ids. The manifest written beside every tile maps one to the
 * other, so that translation happens here rather than being carried around in
 * anyone's head.
 *
 * Usage: node scripts/trace/truth.mjs <reading.json>
 *   where reading.json is { agreed: [...], settled: [...], badges: [...] }
 *
 * Writes trace/truth.json. Entries are only kept when the name is one the
 * legend's index actually lists for that cell — a reader who produces a name
 * from somewhere else has misread the tile, and that must not enter the data.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const T = join(ROOT, 'trace')
const src = process.argv[2]
if (!src) { console.error('usage: truth.mjs <reading.json>'); process.exit(1) }

const read = JSON.parse(readFileSync(src, 'utf8'))
const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Markers are identified by their index in dots-candidates.json, and that index
// moves whenever the detector runs again — the rescue pass added 31 markers and
// re-sorted the array, which silently invalidated every id in the tile
// manifests. So a reading is tied back to the plate by POSITION, which is a
// property of the artwork and cannot be renumbered.
const dots = JSON.parse(readFileSync(join(T, 'dots-candidates.json'), 'utf8')).dots
function markerAt(px, py) {
  let best = -1, bd = 9
  for (let i = 0; i < dots.length; i++) {
    const d = Math.hypot(dots[i].px - px, dots[i].py - py)
    if (d < bd) { bd = d; best = i }
  }
  return best
}

const manifest = new Map()
const loadCell = (cell) => {
  if (manifest.has(cell)) return manifest.get(cell)
  const f = join(T, 'cells', `${cell}.json`)
  const m = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
  manifest.set(cell, m)
  return m
}

const entries = []
const badges = []
const rejected = []
const seen = new Set()

/** One reading: (cell, tile-local marker number, name) -> global marker id. */
function take(cell, k, name, source) {
  const m = loadCell(cell)
  if (!m) { rejected.push(`${cell}: no manifest`); return }
  const row = m.markers.find((x) => x.k === k)
  if (!row) { rejected.push(`${cell}|${k}: no such marker on the tile`); return }
  const id = markerAt(row.px, row.py)
  if (id < 0) { rejected.push(`${cell}|${k}: the marker read there is no longer detected`); return }
  if (!name) { badges.push({ cell, marker: id }); return }
  // The index is the authority on what can be in this cell. Anything else is a
  // misreading, however confident the reader was.
  const ok = m.names.find((n) => norm(n) === norm(name))
  if (!ok) { rejected.push(`${cell}|${k}: "${name}" is not an index name for this cell`); return }
  const key = `${cell}|${id}`
  if (seen.has(key)) return
  seen.add(key)
  entries.push({ cell, marker: id, name: ok, source })
}

// Tiebreak rulings outrank the first-pass agreement: they were made by a third
// reader who was shown exactly where the other two diverged.
for (const r of (read.settled ?? [])) take(r.cell, r.marker, r.name, 'tiebreak')
for (const a of (read.agreed ?? [])) take(a.cell, a.marker, a.name, 'agreed')
for (const b of (read.badges ?? [])) take(b.cell, b.marker, '', 'badge')

// One name can only be in one place. Where two cells claim the same world, keep
// neither rather than pick arbitrarily.
const byName = new Map()
for (const e of entries) {
  const k = norm(e.name)
  if (!byName.has(k)) byName.set(k, [])
  byName.get(k).push(e)
}
const dupes = [...byName.values()].filter((v) => v.length > 1)
const dropped = new Set()
for (const group of dupes) {
  for (const e of group) dropped.add(`${e.cell}|${e.marker}`)
  rejected.push(`"${group[0].name}" claimed in ${group.map((g) => g.cell).join(' and ')} — dropped`)
}
const final = entries.filter((e) => !dropped.has(`${e.cell}|${e.marker}`))

writeFileSync(join(T, 'truth.json'), JSON.stringify({
  note: 'Name-to-marker read off the plate by eye. Outranks width matching in assign.mjs.',
  entries: final,
  badges,
}, null, 1))

const bySource = {}
for (const e of final) bySource[e.source] = (bySource[e.source] || 0) + 1
console.log(`${final.length} markers identified by reading the plate`)
for (const [s, n] of Object.entries(bySource)) console.log(`  ${String(n).padStart(4)}  ${s}`)
console.log(`  ${badges.length} route badges confirmed`)
if (rejected.length) {
  console.log(`\n${rejected.length} readings rejected:`)
  for (const r of rejected.slice(0, 20)) console.log('  ' + r)
  if (rejected.length > 20) console.log(`  … and ${rejected.length - 20} more`)
}
console.log('\n→ trace/truth.json')
