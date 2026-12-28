/**
 * Step 1 of the trace: measure the plate's printed grid.
 *
 * Run: node scripts/trace/lattice.mjs
 * Writes: trace/plate-grid.json
 *
 * Everything else in scripts/trace/ reads that file rather than re-measuring, so
 * the marker positions, the region rings and the final dataset are all expressed
 * in one calibration. Re-run only if the plate image changes.
 */
import sharp from 'sharp'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measurePlateGrid } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const OUT = join(ROOT, 'trace')

/** What the plate prints in its own margins, read off the artwork. */
const FIRST_COLUMN = 'A'
const FIRST_ROW = 1

const { width: W, height: H } = await sharp(PLATE).metadata()
const data = await sharp(PLATE).greyscale().raw().toBuffer()
const g = measurePlateGrid(data, W, H)

const doc = {
  source: 'star_wars___map_of_the_galaxy__cropped.jpg',
  W,
  H,
  firstColumn: FIRST_COLUMN,
  firstRow: FIRST_ROW,
  // Lines bound cells, so N+1 detected rules is N columns.
  columns: g.cols.count - 1,
  rows: g.rows.count - 1,
  colFirst: +g.cols.first.toFixed(3),
  colCell: +g.cols.cell.toFixed(4),
  rowFirst: +g.rows.first.toFixed(3),
  rowCell: +g.rows.cell.toFixed(4),
  fitted: { columnLines: g.cols.inliers, rowLines: g.rows.inliers },
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'plate-grid.json'), JSON.stringify(doc, null, 2))

console.log(`plate ${W}×${H}`)
console.log(`grid  ${doc.columns} columns × ${doc.rows} rows`)
console.log(`cell  ${doc.colCell.toFixed(2)} × ${doc.rowCell.toFixed(2)} px`)
console.log(`fit   ${doc.fitted.columnLines} column lines, ${doc.fitted.rowLines} row lines`)
console.log(`first ${doc.firstColumn} at x=${doc.colFirst}, row ${doc.firstRow} at y=${doc.rowFirst}`)
console.log('→ trace/plate-grid.json')
