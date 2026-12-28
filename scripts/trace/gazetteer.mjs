/**
 * Merge the transcribed index columns into one gazetteer, and check it.
 *
 * The index is the authoritative answer to "what is on this plate, spelled how,
 * in which cell". Everything downstream trusts it, so this is where the
 * transcription gets audited rather than at the end when a bad row has already
 * become a misplaced world.
 *
 * Run: node scripts/trace/gazetteer.mjs
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(ROOT, 'trace', 'index', 'json')
const grid = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))

const LAST_COLUMN = String.fromCharCode('A'.charCodeAt(0) + grid.columns - 1)
const CELL = /^([A-V])-(\d{1,2})$/

const files = readdirSync(SRC).filter((f) => /^col-\d\d\.json$/.test(f)).sort()
const entries = []
const problems = []

for (const f of files) {
  const doc = JSON.parse(readFileSync(join(SRC, f), 'utf8'))
  if (doc.entries.length !== doc.rows) {
    problems.push(`${f}: declares ${doc.rows} rows but lists ${doc.entries.length}`)
  }
  doc.entries.forEach(([name, cell], row) => {
    if (!name || !name.trim()) problems.push(`${f} row ${row}: empty name`)
    // A missing cell is legitimate — the plate omits one — but a malformed one
    // is a transcription slip and must not be silently accepted.
    if (cell !== null) {
      const m = CELL.exec(cell)
      if (!m) problems.push(`${f} row ${row} (${name}): "${cell}" is not a grid reference`)
      else if (+m[2] < grid.firstRow || +m[2] > grid.rows) {
        problems.push(`${f} row ${row} (${name}): row ${m[2]} is off the plate`)
      }
    }
    entries.push({ name, cell, column: doc.column, row })
  })
}

// Alphabetical order is a free integrity check on the whole transcription: the
// index is printed sorted, so a name out of order means a row was misread or a
// line was skipped.
//
// It cannot be a hard gate, though, because the plate is not sorted in ASCII.
// The mapmaker is Hungarian and so is the collation: "cs" is a single letter
// there and sorts after plain "c", which is why Csaus and Csilla are printed
// below Cyrkon. Accents fold to their base letter (Sídi sorts as Sidi), so that
// much is normalised here rather than treated as a difference.
//
// So order is reported as suspects to eyeball, not a failure. It has already
// earned its keep: it caught the two above, and both turned out to be the source
// being itself rather than a misread row.
const key = (s) =>
  s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9 ]/g, '')
const suspects = []
const cols = [...new Set(entries.map((e) => e.column))].sort((a, b) => a - b)
for (const col of cols) {
  const inCol = entries.filter((e) => e.column === col)
  for (let i = 1; i < inCol.length; i++) {
    if (key(inCol[i].name) < key(inCol[i - 1].name)) {
      suspects.push(`col ${col} row ${inCol[i].row}: "${inCol[i].name}" after "${inCol[i - 1].name}"`)
    }
  }
}
// ...and across the column joins, since the index reads column by column.
for (let i = 1; i < cols.length; i++) {
  const prev = entries.filter((e) => e.column === cols[i - 1]).at(-1)
  const next = entries.filter((e) => e.column === cols[i])[0]
  if (key(next.name) < key(prev.name)) {
    suspects.push(`join ${cols[i - 1]}→${cols[i]}: "${next.name}" after "${prev.name}"`)
  }
}

const dupes = new Map()
for (const e of entries) {
  const k = key(e.name)
  if (dupes.has(k)) problems.push(`"${e.name}" appears twice (col ${dupes.get(k)} and col ${e.column})`)
  else dupes.set(k, e.column)
}

console.log(`index: ${entries.length} entries from ${files.length} columns`)
const missing = entries.filter((e) => e.cell === null)
console.log(`  ${missing.length} with no printed grid reference${missing.length ? `: ${missing.map((e) => e.name).join(', ')}` : ''}`)

const byCell = new Map()
for (const e of entries) if (e.cell) byCell.set(e.cell, (byCell.get(e.cell) || 0) + 1)
console.log(`  ${byCell.size} distinct cells occupied (of ${grid.columns * grid.rows})`)
const busiest = [...byCell].sort((a, b) => b[1] - a[1]).slice(0, 5)
console.log(`  busiest: ${busiest.map(([c, n]) => `${c}×${n}`).join(', ')}`)
console.log(`  columns A→${LAST_COLUMN}, rows ${grid.firstRow}→${grid.rows}`)

if (suspects.length) {
  console.log(`\n${suspects.length} out-of-order name(s) — check these are the plate's collation, not a misread:`)
  for (const s of suspects) console.log('  ' + s)
}

if (problems.length) {
  console.error(`\n${problems.length} problem(s):`)
  for (const p of problems.slice(0, 40)) console.error('  ' + p)
  if (problems.length > 40) console.error(`  … and ${problems.length - 40} more`)
  process.exit(1)
}

writeFileSync(
  join(ROOT, 'trace', 'gazetteer.json'),
  JSON.stringify({ source: 'legend index', count: entries.length, entries }, null, 1),
)
console.log('\nOK — wrote trace/gazetteer.json')
