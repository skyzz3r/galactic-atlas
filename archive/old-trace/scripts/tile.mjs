/**
 * Cut a window out of the plate at full resolution, for reading by eye.
 *
 * Run: node scripts/trace/tile.mjs <gx0> <gy0> <gx1> <gy1> [outName] [scale]
 *      node scripts/trace/tile.mjs --px <px> <py> <w> <h> [outName] [scale]
 *
 * Arguments in GRID units by default (survey columns, so "L" is 9), because that
 * is how the trace is organised: one pass per grid cell block. The crop is
 * written to the scratchpad, not the repo — these are working images, not
 * outputs.
 *
 * Scale > 1 upsamples, which is the difference between reading a 9 px label and
 * guessing at it.
 */
import sharp from 'sharp'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeTransform, ORIGIN } from './grid.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')
const SCRATCH = process.env.TRACE_OUT || join(ROOT, 'trace', 'tiles')

const g = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
const T = makeTransform(g, ORIGIN)

const argv = process.argv.slice(2)
let box, name, scale

if (argv[0] === '--px') {
  const [, px, py, w, h, n, s] = argv
  box = { left: Math.round(+px), top: Math.round(+py), width: Math.round(+w), height: Math.round(+h) }
  name = n || `px_${px}_${py}`
  scale = +(s || 1)
} else {
  const [gx0, gy0, gx1, gy1, n, s] = argv
  const a = T.gridToPixel(+gx0, +gy0)
  const b = T.gridToPixel(+gx1, +gy1)
  box = {
    left: Math.round(a.px),
    top: Math.round(a.py),
    width: Math.round(b.px - a.px),
    height: Math.round(b.py - a.py),
  }
  name = n || `g_${gx0}_${gy0}__${gx1}_${gy1}`
  scale = +(s || 1)
}

// Clamp to the image, so a window that runs off the plate still yields a crop.
box.left = Math.max(0, Math.min(g.W - 1, box.left))
box.top = Math.max(0, Math.min(g.H - 1, box.top))
box.width = Math.max(1, Math.min(g.W - box.left, box.width))
box.height = Math.max(1, Math.min(g.H - box.top, box.height))

if (!existsSync(SCRATCH)) mkdirSync(SCRATCH, { recursive: true })
const out = join(SCRATCH, `${name}.png`)

let img = sharp(PLATE).extract(box)
if (scale !== 1) img = img.resize(Math.round(box.width * scale), Math.round(box.height * scale), { kernel: 'lanczos3' })
await img.png().toFile(out)

console.log(JSON.stringify({ out, box, scale, topLeftGrid: T.toGrid(box.left, box.top) }))
