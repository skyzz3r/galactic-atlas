/**
 * Render a block of the plate for reading, every detected symbol numbered.
 * Run: node scripts/trace/sheet.mjs <x0> <y0> <x1> <y1> <out.png> [scale]
 *      (plate pixels)
 */
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const g = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
const M = JSON.parse(readFileSync(join(ROOT, 'trace', process.env.MARKERS || 'markers.json'), 'utf8'))
const [x0, y0, x1, y1] = process.argv.slice(2, 6).map(Number)
const out = process.argv[6], S = +(process.argv[7] || 3)
const w = x1 - x0, h = y1 - y0
const body = await sharp(join(ROOT, g.source)).extract({ left: x0, top: y0, width: w, height: h }).resize({ width: Math.round(w * S), kernel: 'lanczos3' }).toBuffer()
const b = []
const minSq = +(process.env.MINSQ || 0)
M.forEach((m, i) => {
  if (m.px < x0 - 5 || m.px > x1 + 5 || m.py < y0 - 5 || m.py > y1 + 5) return
  if (m.kind !== 'ring' && m.r < minSq) return
  const x = (m.px - x0) * S, y = (m.py - y0) * S
  const c = m.kind === 'ring' ? '#00ff66' : m.kind === 'square' ? '#ffee00' : '#ff40ff'
  const t = String(m.id ?? i)
  // The number goes INSIDE the symbol, where the plate never prints anything.
  b.push(`<text x="${x}" y="${y + 5}" text-anchor="middle" font-family="Arial Narrow, Arial" font-weight="700" font-size="${m.r > 9 ? 17 : 14}" fill="${c}" stroke="#000" stroke-width="2.6" paint-order="stroke">${t}</text>`)
})
for (let k = 0; k <= 22; k++) { const x = (g.colFirst + k * g.colCell - x0) * S; if (x > 0 && x < w * S) b.push(`<text x="${x + 4}" y="13" font-family="Arial" font-size="14" font-weight="700" fill="#f0f">${String.fromCharCode(65 + k)}→</text>`) }
for (let k = 0; k <= 21; k++) { const y = (g.rowFirst + k * g.rowCell - y0) * S; if (y > 0 && y < h * S) b.push(`<text x="2" y="${y + 15}" font-family="Arial" font-size="14" font-weight="700" fill="#f0f">${k + 1}↓</text>`) }
await sharp(body).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * S)}" height="${Math.round(h * S)}">${b.join('')}</svg>`), left: 0, top: 0 }]).png().toFile(out)
