/**
 * Turn every printed label into a measurement: how many glyphs, and how wide
 * each one is.
 *
 * This is not OCR and does not try to be. Reading 1,500 stylised labels off a
 * nebula is exactly the job that produced the wrong dataset last time. The index
 * changes the problem: for any cell, the legend already says which handful of
 * names are in it, so a label does not have to be *read*, only *told apart* from
 * five or six alternatives. A glyph-width fingerprint does that, and it is
 * measured rather than recognised.
 *
 * Exports the measuring so assign.mjs can score candidates against it.
 */
import sharp from 'sharp'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PLATE = join(ROOT, 'star_wars___map_of_the_galaxy__cropped.jpg')

/** Label text is near-white; everything under it is not. */
const INK = 150
/** Columns with no ink wider than this separate words, not letters. */
const SPACE_GAP = 4

/** Load the plate once: luminance for measuring, colour for telling label styles apart. */
export async function loadPlate() {
  const { data, info } = await sharp(PLATE).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const W = info.width, H = info.height
  const lum = new Uint8Array(W * H)
  for (let i = 0, p = 0; i < lum.length; i++, p += 3) {
    lum[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8
  }
  return { lum, rgb: data, W, H }
}

/**
 * Which of the plate's two label styles this is.
 *
 * Ordinary worlds are captioned in small white type; the ones the map wants to
 * emphasise get larger ORANGE type. The two are set at different sizes, so they
 * need different pixels-per-character — fitting one scale across both is what
 * put Rodia on Iskalon's marker.
 */
export function labelStyle({ rgb, lum, W }, box) {
  let warm = 0, n = 0, top = Infinity, bot = -Infinity
  for (let y = box.y0; y <= box.y1; y++) {
    for (let x = box.x0; x <= box.x1; x++) {
      const k = y * W + x
      if (lum[k] < INK) continue
      const p = k * 3
      n++
      if (y < top) top = y
      if (y > bot) bot = y
      if (rgb[p] > rgb[p + 2] + 22) warm++
    }
  }
  return {
    style: n && warm / n > 0.4 ? 'orange' : 'white',
    capHeight: n ? bot - top + 1 : 0,
  }
}

/**
 * Measure one label box: the run-lengths of inked and blank columns.
 *
 * Vertical projection only. Letters in this typeface are separated by clear
 * column gaps, and a projection is immune to the things that break component
 * labelling here — a hyperlane crossing the text, or two letters whose serifs
 * touch.
 */
export function measureLabel({ lum, W }, box, pad = 2) {
  const x0 = Math.max(0, box.x0 - pad)
  const x1 = Math.min(W - 1, box.x1 + pad)
  const y0 = Math.max(0, box.y0 - pad)
  const y1 = Math.min(box.y1 + pad, 1e9)

  const cols = []
  for (let x = x0; x <= x1; x++) {
    let n = 0
    for (let y = y0; y <= y1; y++) if (lum[y * W + x] >= INK) n++
    cols.push(n)
  }

  // Runs of inked columns are glyphs; wide blank runs are word breaks.
  const glyphs = []
  let run = 0
  let gap = 0
  for (let i = 0; i < cols.length; i++) {
    if (cols[i] > 0) {
      if (run === 0 && gap >= SPACE_GAP && glyphs.length) glyphs.push({ space: true })
      run++
      gap = 0
    } else {
      if (run > 0) { glyphs.push({ w: run }); run = 0 }
      gap++
    }
  }
  if (run > 0) glyphs.push({ w: run })

  const letters = glyphs.filter((g) => !g.space)
  return {
    width: x1 - x0,
    height: y1 - y0,
    glyphs: letters.map((g) => g.w),
    spaces: glyphs.filter((g) => g.space).length,
    ink: cols.reduce((a, b) => a + b, 0),
  }
}

/**
 * Predicted glyph count for a name.
 *
 * The projection merges letters that touch and splits ones with an internal gap,
 * so this is an estimate, not a count of characters — which is why it is scored
 * with tolerance rather than matched exactly.
 */
export function expectedGlyphs(name) {
  // Punctuation the typeface draws as its own mark; spaces are counted apart.
  return name.replace(/[ ]/g, '').replace(/[^A-Za-z0-9'\-.,/]/g, '').length
}

export function expectedSpaces(name) {
  return (name.match(/ /g) || []).length
}

if (process.argv[1] && process.argv[1].endsWith('glyphs.mjs')) {
  // Calibrate: on cells the index and the detector already agree are a single
  // world, the label's text is known, so the relationship between a name and its
  // printed width can be measured rather than assumed.
  const L = JSON.parse(readFileSync(join(ROOT, 'trace', 'labels.json'), 'utf8'))
  const G = JSON.parse(readFileSync(join(ROOT, 'trace', 'gazetteer.json'), 'utf8')).entries

  const want = new Map()
  for (const e of G) if (e.cell) want.set(e.cell, (want.get(e.cell) || 0) + 1)
  const det = new Map()
  for (const d of L.dots) det.set(d.ref, (det.get(d.ref) || 0) + 1)

  const known = []
  for (const d of L.dots) {
    if (!d.label) continue
    if (want.get(d.ref) === 1 && det.get(d.ref) === 1) {
      known.push({ dot: d, name: G.find((e) => e.cell === d.ref).name })
    }
  }

  const plate = await loadPlate()
  console.log(`calibrating on ${known.length} labels whose text the index already fixes\n`)
  let sumRatio = 0
  const rows = []
  for (const k of known) {
    const m = measureLabel(plate, k.dot.label)
    const exp = expectedGlyphs(k.name)
    sumRatio += m.width / Math.max(1, exp)
    rows.push({ name: k.name, glyphs: m.glyphs.length, exp, width: m.width, spaces: m.spaces, expSp: expectedSpaces(k.name) })
  }
  for (const r of rows.slice(0, 25)) {
    const flag = Math.abs(r.glyphs - r.exp) > 1 ? '  <-- glyph count off' : ''
    console.log(
      `${r.name.padEnd(22)} glyphs ${String(r.glyphs).padStart(2)} vs ${String(r.exp).padStart(2)} expected` +
      `   spaces ${r.spaces}/${r.expSp}   width ${String(r.width).padStart(3)}px${flag}`,
    )
  }
  const err = rows.map((r) => r.glyphs - r.exp)
  const exact = err.filter((e) => e === 0).length
  const within1 = err.filter((e) => Math.abs(e) <= 1).length
  console.log(`\nglyph count exact on ${exact}/${rows.length}, within 1 on ${within1}/${rows.length}`)
  console.log(`mean width per glyph: ${(sumRatio / rows.length).toFixed(2)} px`)
}
