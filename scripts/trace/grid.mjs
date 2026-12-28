/**
 * The plate's printed grid, and the pixel ↔ grid ↔ scene transform everything
 * traced off the artwork goes through.
 *
 * The atlas has the standard galactic grid drawn on it, so nothing here is a
 * guess: find the printed rules, fit a lattice to them, and every later step can
 * turn a label's pixel into a grid reference and a scene coordinate. This is the
 * one place that conversion lives — the marker detector, the region segmenter
 * and the assembler all import it, so they cannot drift apart.
 *
 * Extracted from scripts/build-data.mjs, which fitted the same lattice to place
 * the backdrop. Same detector, same RANSAC, now shared.
 */

/**
 * Local-contrast ridge score along one axis.
 *
 * A grid line is brighter than the pixels a few columns either side, all the way
 * down its length. Scoring it that way cancels the galaxy underneath, which is
 * far brighter than the line but varies slowly.
 */
export function ridgeScores(N, M, at, gap = 5) {
  const s = new Float64Array(N)
  for (let i = gap; i < N - gap; i++) {
    let acc = 0
    for (let j = 0; j < M; j++) acc += Math.max(0, at(i, j) - 0.5 * (at(i - gap, j) + at(i + gap, j)))
    s[i] = acc / M
  }
  return s
}

export function peaksOf(s, minGap = 40) {
  const max = Math.max(...s)
  const out = []
  for (let i = 1; i < s.length - 1; i++) {
    if (s[i] < max * 0.18 || s[i] < s[i - 1] || s[i] < s[i + 1]) continue
    const last = out[out.length - 1]
    if (last && i - last.i < minGap) {
      if (s[i] > last.v) out[out.length - 1] = { i, v: s[i] }
      continue
    }
    out.push({ i, v: s[i] })
  }
  return out
}

/**
 * Fit `p = first + index * cell` to detected peaks.
 *
 * Straight least squares is not safe here: the plate has bright features that
 * score as ridges (a nebula edge, the scale-bar box), and one of those dragged
 * the endpoint by a fifth of a cell in testing. So every peak is tried as the
 * lattice phase and the one with the most inliers wins — 23 real lines agree
 * with each other and a stray agrees with nobody — then the inliers are fitted.
 */
export function lattice(peaks) {
  if (peaks.length < 4) throw new Error('too few grid lines detected')
  const d = []
  for (let i = 1; i < peaks.length; i++) d.push(peaks[i].i - peaks[i - 1].i)
  d.sort((a, b) => a - b)
  let cell = d[d.length >> 1]
  let first = 0, count = 0, inliers = 0

  for (let round = 0; round < 3; round++) {
    let best = null
    for (const ref of peaks) {
      const tol = cell * 0.12
      const seen = new Map()
      for (const p of peaks) {
        const k = Math.round((p.i - ref.i) / cell)
        if (Math.abs(p.i - (ref.i + k * cell)) > tol) continue
        const cur = seen.get(k)
        if (!cur || p.v > cur.v) seen.set(k, p)
      }
      if (!best || seen.size > best.size) best = seen
    }
    const pts = [...best].sort((a, b) => a[0] - b[0])
    const n = pts.length
    const mk = pts.reduce((s, [k]) => s + k, 0) / n
    const mv = pts.reduce((s, [, p]) => s + p.i, 0) / n
    let num = 0, den = 0
    for (const [k, p] of pts) { num += (k - mk) * (p.i - mv); den += (k - mk) ** 2 }
    cell = num / den
    // The fit is anchored on an arbitrary inlier index; re-anchor to the lowest
    // detected line so `first` is the outermost printed boundary.
    first = mv - cell * mk + pts[0][0] * cell
    count = pts[n - 1][0] - pts[0][0] + 1
    inliers = n
  }
  return { first, cell, count, inliers }
}

/** Measure both axes of a greyscale raster. `data` is one byte per pixel. */
export function measurePlateGrid(data, W, H) {
  const L = (x, y) => data[y * W + x]
  const cols = lattice(peaksOf(ridgeScores(W, H, (x, y) => L(x, y))))
  const rows = lattice(peaksOf(ridgeScores(H, W, (y, x) => L(x, y))))
  return { W, H, cols, rows }
}

/**
 * The transform every traced pixel goes through.
 *
 * `grid` is what lattice.mjs wrote; `origin` is the survey's own grid origin
 * (cx, cy in grid units) so the traced dataset lands in the same scene space the
 * app has always used — the camera, the plate fit and the region rings all
 * assume the galactic centre is at (0, 0).
 */
export function makeTransform(g, origin) {
  const { colFirst, colCell, rowFirst, rowCell, firstColumn, firstRow } = g
  const { cx, cy, unit } = origin
  // Survey column index of the plate's leftmost printed column. The survey calls
  // X=0 "C"; the plate starts at "A", so its columns are shifted two west.
  const colShift = firstColumn.charCodeAt(0) - 'C'.charCodeAt(0)

  /** Pixel → fractional survey grid coordinate. */
  const toGrid = (px, py) => ({
    gx: (px - colFirst) / colCell + colShift,
    gy: (py - rowFirst) / rowCell + firstRow,
  })

  /** Fractional survey grid → scene units. */
  const toScene = (gx, gy) => ({
    x: +((gx - cx) * unit).toFixed(3),
    z: +((gy - cy) * unit).toFixed(3),
  })

  return {
    colShift,
    toGrid,
    toScene,
    /** Pixel → scene, the composition every tracer actually wants. */
    pixelToScene: (px, py) => {
      const { gx, gy } = toGrid(px, py)
      return toScene(gx, gy)
    },
    /** Pixel → the printed cell reference, e.g. "R-16". */
    pixelToRef: (px, py) => {
      const { gx, gy } = toGrid(px, py)
      return `${String.fromCharCode(67 + Math.floor(gx))}-${Math.floor(gy)}`
    },
    /** Inverse, for drawing overlays back onto the plate during verification. */
    gridToPixel: (gx, gy) => ({
      px: colFirst + (gx - colShift) * colCell,
      py: rowFirst + (gy - firstRow) * rowCell,
    }),
  }
}

/** The survey grid origin, shared by the plate fit and every traced record. */
export const ORIGIN = {
  unit: 10,
  cx: 9.355826839788156,
  cy: 11.011661536579387,
}
