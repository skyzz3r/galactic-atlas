/**
 * Render one grid cell of the plate, with every detected marker numbered and the
 * index's names for that cell listed beside it.
 *
 * This is the ground-truth tool. The assigner matches labels to names by width;
 * that has to be *measured*, not trusted, so a sample of cells is read here by
 * eye and the assignment scored against it (see verify.mjs).
 *
 * Run: node scripts/trace/cell.mjs R-7 [more cells…]
 */
import sharp from 'sharp'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const T = join(ROOT, 'trace')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const OUT = join(T, 'cells')
mkdirSync(OUT, { recursive: true })

const g = JSON.parse(readFileSync(join(T, 'plate-grid.json'), 'utf8'))
const tf = makeTransform(g, ORIGIN)
const marks = JSON.parse(readFileSync(join(T, 'labels.json'), 'utf8')).dots
const gaz = JSON.parse(readFileSync(join(T, 'gazetteer.json'), 'utf8')).entries
const placed = JSON.parse(readFileSync(join(T, 'placements.json'), 'utf8')).placements

const BLIND = process.argv.includes('--blind')
const CELLS = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const SCALE = 3
const PAD = 26          // pixels of neighbouring cell to show, so edge markers make sense
const MARGIN = 460      // room for the name list

for (const cell of CELLS) {
  const [col, row] = cell.split('-')
  const gx = col.charCodeAt(0) - 'A'.charCodeAt(0) + tf.colShift
  const gy = +row
  const a = tf.gridToPixel(gx, gy)
  const b = tf.gridToPixel(gx + 1, gy + 1)

  const left = Math.round(a.px) - PAD
  const top = Math.round(a.py) - PAD
  const w = Math.round(b.px - a.px) + PAD * 2
  const h = Math.round(b.py - a.py) + PAD * 2

  const mine = marks.filter((m) => m.ref === cell)
  const names = gaz.filter((e) => e.cell === cell)

  const body = await sharp(PLATE)
    .extract({ left, top, width: w, height: h })
    .resize({ width: w * SCALE, kernel: 'lanczos3' })
    .toBuffer()

  const cx = (p) => (p - left) * SCALE
  const cy = (p) => (p - top) * SCALE

  const bits = []
  // The cell's own boundary, so it is obvious which markers belong to it.
  bits.push(
    `<rect x="${PAD * SCALE}" y="${PAD * SCALE}" width="${(w - PAD * 2) * SCALE}" height="${(h - PAD * 2) * SCALE}" ` +
    `fill="none" stroke="#ff00d0" stroke-width="2" stroke-dasharray="8 6"/>`,
  )
  mine.forEach((m, k) => {
    const x = cx(m.px), y = cy(m.py)
    bits.push(`<circle cx="${x}" cy="${y}" r="${(m.r + 5) * SCALE}" fill="none" stroke="#00ff88" stroke-width="2.5"/>`)
    // What the assigner decided this marker is. Drawing the answer onto the
    // artwork is the only honest way to check it — a table of names and costs
    // looks equally plausible whether it is right or wrong.
    const got = placed.find((p) => p.marker === m.i)
    // Blind mode shows only the marker number. Showing the current answer turns
    // reading into confirming, and a wrong answer that looks plausible is
    // exactly what this is meant to catch.
    const tag = BLIND ? String(k) : `${k}${got ? ' ' + got.name.replace(/&/g, '&amp;') : ' ?'}`
    bits.push(
      `<text x="${x + (m.r + 8) * SCALE}" y="${y - (m.r + 6) * SCALE}" fill="${BLIND || got ? '#00ff88' : '#ff5f56'}" ` +
      `font-family="monospace" font-size="30" font-weight="bold">${tag}</text>`,
    )
    // Outline the label the pairing step attached to this marker.
    if (m.label) {
      bits.push(
        `<rect x="${cx(m.label.x0)}" y="${cy(m.label.y0)}" width="${(m.label.x1 - m.label.x0) * SCALE}" ` +
        `height="${(m.label.y1 - m.label.y0) * SCALE}" fill="none" stroke="#ffcc00" stroke-width="1.5"/>`,
      )
    }
  })

  const lines = names.map((e, i) => `<text x="18" y="${70 + i * 34}" fill="#e8e8ea" font-family="monospace" font-size="26">${e.name.replace(/&/g, '&amp;')}</text>`)
  const head = `<text x="18" y="34" fill="#ffb020" font-family="monospace" font-size="28" font-weight="bold">${cell} — index lists ${names.length}, detector found ${mine.length}</text>`

  const svg = Buffer.from(
    `<svg width="${w * SCALE + MARGIN}" height="${Math.max(h * SCALE, 80 + names.length * 34)}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect width="100%" height="100%" fill="#0b0b0d"/>${head}` +
    `<g transform="translate(${MARGIN},0)">${bits.join('')}</g>${lines.join('')}</svg>`,
  )

  await sharp(svg)
    .composite([{ input: body, left: MARGIN, top: 0 }, { input: Buffer.from(`<svg width="${w * SCALE}" height="${h * SCALE}" xmlns="http://www.w3.org/2000/svg">${bits.join('')}</svg>`), left: MARGIN, top: 0 }])
    .png()
    .toFile(join(OUT, `${cell}.png`))
  writeFileSync(join(OUT, `${cell}.json`), JSON.stringify({
    cell,
    names: names.map((e) => e.name),
    markers: mine.map((m, k) => ({ k, marker: m.i, px: m.px, py: m.py, labelled: !!m.label })),
    current: Object.fromEntries(mine.map((m, k) => [k, placed.find((p) => p.marker === m.i)?.name ?? null])),
  }))
  console.log(`${cell}: ${names.length} names, ${mine.length} markers → trace/cells/${cell}.png`)
}
