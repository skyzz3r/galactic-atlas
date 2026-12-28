/**
 * Draw the fitted lattice back onto the plate, so the alignment can be seen and
 * not just believed. verify-grid.mjs is the numeric check; this is the picture.
 *
 * Run: node scripts/trace/overlay-grid.mjs [outdir]
 */
import { readFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = process.argv[2] || join(ROOT, 'trace', 'tiles')
mkdirSync(OUT, { recursive: true })

const g = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
const { W, H, colFirst, colCell, rowFirst, rowCell } = g

// Magenta is the one hue the plate never uses, so a fitted rule sitting on a
// printed one is unambiguous — no "is that the artwork or my line?".
const lines = []
for (let k = 0; k <= g.columns; k++) {
  const x = colFirst + k * colCell
  lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#ff00d0" stroke-width="1.5"/>`)
}
for (let k = 0; k <= g.rows; k++) {
  const y = rowFirst + k * rowCell
  lines.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#ff00d0" stroke-width="1.5"/>`)
}
const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${lines.join('')}</svg>`)

// sharp applies resize before composite in one pipeline, so flatten first.
const full = await sharp(join(ROOT, g.source)).composite([{ input: svg, top: 0, left: 0 }]).toBuffer()

await sharp(full).resize(1500).jpeg({ quality: 82 }).toFile(join(OUT, 'grid_overlay.jpg'))

// Corners at 1:1 — a whole-plate view hides a 2 px error, a corner cannot.
const S = 620
for (const [name, left, top] of [
  ['tl', 0, 0],
  ['tr', W - S, 0],
  ['bl', 0, H - S],
  ['br', W - S, H - S],
  ['mid', Math.round(W / 2 - S / 2), Math.round(H / 2 - S / 2)],
]) {
  await sharp(full).extract({ left, top, width: S, height: S }).png().toFile(join(OUT, `grid_${name}.png`))
}
console.log('wrote grid_overlay.jpg + 5 corner crops to', OUT)
