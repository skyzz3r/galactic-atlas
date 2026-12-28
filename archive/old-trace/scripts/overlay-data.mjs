/**
 * Draw the finished dataset back onto the plate it came from.
 *
 * The browser shows the map in 3D, with a camera and a theme in the way. This
 * puts the data flat on the artwork at 1:1, so the only question left is the one
 * that matters: does each world sit on the dot the map drew for it?
 *
 * Run: node scripts/trace/overlay-data.mjs [outdir] [cells…]
 */
import sharp from 'sharp'
import { readFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const T = join(ROOT, 'trace')
const argv = process.argv.slice(2)
const OUT = argv[0] && !/^[A-V]-\d+$/.test(argv[0]) ? argv[0] : join(T, 'tiles')
mkdirSync(OUT, { recursive: true })

const g = JSON.parse(readFileSync(join(T, 'plate-grid.json'), 'utf8'))
const tf = makeTransform(g, ORIGIN)
const P = JSON.parse(readFileSync(join(ROOT, 'public', 'data', 'planets.json'), 'utf8'))
const PLATE = join(ROOT, g.source)

/** Scene units → plate pixels: the inverse of what the build did. */
const toPx = (p) => tf.gridToPixel(p.x / ORIGIN.unit + ORIGIN.cx, p.z / ORIGIN.unit + ORIGIN.cy)

const COLOR = { survey: '#36ff9e', plate: '#ffd23b', cell: '#ff4d6d' }

function marks(list, scale, ox, oy, withNames) {
  const out = []
  for (const p of list) {
    const { px, py } = toPx(p)
    const x = (px - ox) * scale
    const y = (py - oy) * scale
    const c = COLOR[p.placed] ?? '#ffffff'
    out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(7 * scale).toFixed(1)}" fill="none" stroke="${c}" stroke-width="${(1.6 * scale).toFixed(1)}"/>`)
    if (withNames) {
      out.push(`<text x="${(x + 11 * scale).toFixed(1)}" y="${(y - 7 * scale).toFixed(1)}" fill="${c}" font-family="monospace" font-size="${(11 * scale).toFixed(0)}">${p.name.replace(/&/g, '&amp;')}</text>`)
    }
  }
  return out.join('')
}

// Whole plate, no names — is the constellation of rings in the right places?
{
  const S = 0.42
  const W = Math.round(g.W * S)
  const H = Math.round(g.H * S)
  const svg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${marks(P, S, 0, 0, false)}</svg>`)
  const body = await sharp(PLATE).resize(W).toBuffer()
  await sharp(body).composite([{ input: svg, top: 0, left: 0 }]).jpeg({ quality: 88 }).toFile(join(OUT, 'overlay-all.jpg'))
  console.log('→ overlay-all.jpg  (whole plate, every world ringed)')
}

// Named close-ups, so each name can be checked against the printed caption.
for (const cell of argv.filter((a) => /^[A-V]-\d+$/.test(a))) {
  const gx = cell.charCodeAt(0) - 65 + tf.colShift
  const gy = +cell.split('-')[1]
  const a = tf.gridToPixel(gx, gy)
  const b = tf.gridToPixel(gx + 2, gy + 2)
  const left = Math.round(a.px)
  const top = Math.round(a.py)
  const w = Math.round(b.px - a.px)
  const h = Math.round(b.py - a.py)
  const S = 2.2
  const mine = P.filter((p) => {
    const { px, py } = toPx(p)
    return px >= left - 20 && px <= left + w + 20 && py >= top - 20 && py <= top + h + 20
  })
  const body = await sharp(PLATE).extract({ left, top, width: w, height: h }).resize({ width: Math.round(w * S) }).toBuffer()
  const svg = Buffer.from(`<svg width="${Math.round(w * S)}" height="${Math.round(h * S)}" xmlns="http://www.w3.org/2000/svg">${marks(mine, S, left, top, true)}</svg>`)
  await sharp(body).composite([{ input: svg, top: 0, left: 0 }]).png().toFile(join(OUT, `overlay-${cell}.png`))
  console.log(`→ overlay-${cell}.png  (${mine.length} worlds)`)
}
console.log('green = survey coords · amber = traced marker · red = cell centre only')
