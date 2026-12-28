/**
 * Cut the legend's INDEX into readable, numbered strips.
 *
 * The index is the authoritative list of what is on the plate: every world, its
 * canonical spelling, and the grid cell it sits in. It is set as ten columns of
 * `NAME  G-N` at a ~20.8 px pitch — too small to read reliably at 1:1 and far
 * too long to read in one go, so it is cut into short strips and upscaled.
 *
 * Two things here exist purely to stop silent corruption:
 *
 * - **The bounds run into the gutters both ways.** The longest names overhang
 *   what a brightness profile detects ("AMAXINE SPACE STATION") and the widest
 *   references overhang the code block ("M-20"). A clipped edge still reads as a
 *   plausible name, so it would enter the dataset unnoticed.
 * - **Every row is numbered in the margin.** The row index is what pairs a name
 *   to its place in the column, and a transcription that slips one line puts
 *   every later name on the wrong grid cell. Numbering makes that visible.
 *
 * Geometry is measured, not assumed: see the constants below.
 *
 * Run: node scripts/trace/index-strips.mjs [outdir]
 */
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const SRC = join(ROOT, 'star_wars___map_of_the_galaxy__updated__04_2026__by_86botond_dk0a06y.jpg')
const OUT = process.argv[2] || join(ROOT, 'trace', 'index')
mkdirSync(OUT, { recursive: true })

const COLUMNS = [
  [60, 421], [425, 794], [798, 1121], [1125, 1479], [1483, 1782],
  [1786, 2076], [2080, 2421], [2425, 2782], [2786, 3119], [3123, 3427],
]
// Measured off the plate — all ten columns share a baseline, and the last runs
// four entries longer than the rest.
const ROW0 = 420
const PITCH = 20.829
const ROWS = COLUMNS.map((_, i) => (i === 9 ? 151 : 147))

const CHUNK = 30
const SCALE = 3
const MARGIN = 132   // room for the row numbers, added as new canvas

export const GEOMETRY = { ROW0, PITCH, ROWS, COLUMNS }

let written = 0
for (let c = 0; c < COLUMNS.length; c++) {
  const [x0, x1] = COLUMNS[c]
  const total = ROWS[c]
  for (let start = 0; start < total; start += CHUNK) {
    const n = Math.min(CHUNK, total - start)
    // Cut on the row baseline, half a pitch above the first glyph, so a whole
    // number of entries lands in the strip and none is sliced in two.
    const top = Math.round(ROW0 + (start - 0.25) * PITCH)
    const height = Math.round(n * PITCH) + 6
    const W = (x1 - x0) * SCALE

    const body = await sharp(SRC)
      .extract({ left: x0, top, width: x1 - x0, height })
      .resize({ width: W, kernel: 'lanczos3' })
      .normalise()
      .toBuffer()
    const meta = await sharp(body).metadata()

    const ticks = []
    for (let r = 0; r < n; r++) {
      // Centre of the glyph row, in the resized strip's own coordinates.
      const y = ((ROW0 + (start + r) * PITCH + 6) - top) * SCALE
      ticks.push(
        `<text x="${MARGIN - 20}" y="${y}" fill="#ffb020" font-family="monospace" ` +
        `font-size="30" text-anchor="end">${start + r}</text>`,
      )
    }
    const svg = Buffer.from(
      `<svg width="${MARGIN + meta.width}" height="${meta.height}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="100%" height="100%" fill="#0b0b0d"/>${ticks.join('')}</svg>`,
    )

    await sharp(svg)
      .composite([{ input: body, left: MARGIN, top: 0 }])
      .png()
      .toFile(join(OUT, `col${String(c + 1).padStart(2, '0')}-r${String(start).padStart(3, '0')}.png`))
    written++
  }
}
console.log(`wrote ${written} strips to ${OUT}`)
console.log(`entries: ${ROWS.reduce((a, b) => a + b, 0)} across ${COLUMNS.length} columns`)
