/** The opening crawl: a page of text on a floor that runs away from you, scrolling to where it can no longer be read. */
import { BODY, TITLE, clamp, coarse, css, keep, lerp, reader, sheet, step, wide, type Painter, type Sheet } from './kit.ts'

/** One line of the page: its words and where each starts, all from the left and the top of the page, frame units. */
type Row = { words: [string, number][]; font: string; weight: number; size: number; y: number }
type Page = { rows: Row[]; h: number }
const pages = keep<Page>(8), prints = keep<Sheet>(110)

function setPage(title: string, text: string, size: number, w: number): Page {
  const rows: Row[] = []
  let y = 0
  const centred = (s: string, font: string, weight: number, at: number, lead: number) => { rows.push({ words: [[s, (w - wide(font, weight, s) * at) / 2]], font, weight, size: at, y: (y += at * lead) }) }
  // First the number of the part, then its name as wide as the page allows.
  title.split('\n').filter((s) => s.trim()).forEach((s, i, all) => { if (!i && all.length > 1) centred(s, BODY, 600, size * 1.05, 0.9); else centred(s, TITLE, 800, Math.min(size * 2.1, (w * 0.98) / wide(TITLE, 800, s)), i ? 1.12 : 0.9) })
  if (y) y += size * 1.25
  const em = (s: string) => wide(BODY, 600, s) * size, gap = em('n n') - em('nn')
  for (const p of text.split('\n').map((s) => s.trim())) {
    if (!p) { y += size * 0.95; continue }
    const lines: string[][] = [[]]
    let run = 0
    for (const word of p.split(/\s+/)) { const l = em(word); if (run && run + gap + l > w) { lines.push([]); run = 0 } lines[lines.length - 1].push(word); run += (run ? gap : 0) + l }
    lines.forEach((l, i) => {
      // Both edges straight, but for the last line of a paragraph, and any line that would have to be torn apart for it.
      const free = w - l.reduce((n, s) => n + em(s), 0), even = i < lines.length - 1 && l.length > 1 && free / (l.length - 1) < size * 1.5 ? free / (l.length - 1) : gap
      let x = 0
      rows.push({ words: l.map((s) => { const at = x; x += em(s) + even; return [s, at] }), font: BODY, weight: 600, size, y: (y += size * 1.4) })
    })
  }
  return { rows, h: y }
}

/** Letters reach this far above and below the foot of their line, ems. */
const OVER = 0.95, UNDER = 0.35
export const crawl: Painter = (ctx, l, f, g) => {
  const v = reader(l, f.t), { W, H, k } = f.sight, size = v<number>('size'), w = Math.min(W * 0.9, size * 19), page = pages(`${v('title')}|${v('text')}|${size}|${w}`, () => setPage(String(v('title') ?? ''), String(v('text') ?? ''), size, w)), color = Array.isArray(l.p.color) ? coarse(v('color')) : v<string>('color')
  const lean = (lerp(8, 68, (clamp(v<number>('tilt'), 0.1, 1) - 0.1) / 0.9) * Math.PI) / 180, cos = Math.cos(lean), tall = Math.min(2.1, 1.35 / cos), eye = H * 0.88, sin = Math.sin(lean), all = ctx.globalAlpha * clamp(v<number>('alpha')) * step(g.q, 0, 1)
  // As `travel` in ui/logo.ts: a point `d` up the page is seen at the scale s = 1 / (1 + d run), and `far` (1 - s) above the foot of the frame, `far` being the horizon.
  // The page is printed `tall` times as high as it is wide, as the films' was: a floor flattens what lies on it.
  const run = (sin * tall) / eye, far = (eye * cos) / sin, off = (s: number) => (1 / s - 1) / run, GONE = 0.2, last = Math.max(GONE, 1 - (H + size) / far)
  // It ends with the last line about to go, not long after: a page that has left is an empty screen.
  const stop = last > GONE ? last : 0.27
  if (all <= 0.003 || !page.rows.length) return null
  const along = clamp((f.t - l.start) / (l.end - l.start)), top = lerp(-size * 0.4, page.h + off(stop), along)
  for (const r of page.rows) {
    const lo = top - r.y - UNDER * r.size, hi = lo + (OVER + UNDER) * r.size
    if (hi <= 0) break
    const near = 1 / (1 + Math.max(0, lo) * run), away = 1 / (1 + hi * run)
    if (near <= last * 0.99) continue
    // A print of the line as sharp as it is needed here: narrower with distance, and flatter still. They go by steps of a third or so, and are kept.
    const fine = (s: number) => 2 ** (Math.ceil(Math.log2(s) * 2) / 2), kx = k * fine(near), ky = k * fine(tall * cos * near * near), pad = 3
    const print = prints(`${r.words.map((x) => x[0]).join(' ')}|${r.font}|${r.size.toFixed(1)}|${w.toFixed(1)}|${color}|${kx}|${ky}`, () => {
      const [cv, x] = sheet(w * kx + pad * 2, (OVER + UNDER) * r.size * ky + pad * 2)
      x.setTransform(kx, 0, 0, ky, pad, pad); x.font = css(r.font, r.weight, r.size); x.fillStyle = color
      for (const [s, at] of r.words) x.fillText(s, at, OVER * r.size)
      return cv
    }) as CanvasImageSource & { width: number; height: number }
    // One strip for every row of pixels it covers.
    const from = Math.max(0, Math.floor((H - far * (1 - away)) * k)), to = Math.min(Math.ceil(H * k), Math.ceil((H - far * (1 - near)) * k))
    for (let j = from; j < to; j++) {
      const s0 = 1 - (H - (j + 1) / k) / far, s1 = 1 - (H - j / k) / far, s = (s0 + s1) / 2, a = step(s, last > GONE ? 0 : GONE, last > GONE ? 0.01 : 0.42)
      if (s1 <= 0.02 || a <= 0) continue
      const d0 = off(Math.min(1, s0)), d1 = off(s1), sy = (hi - d1) * ky + pad, sh = (d1 - d0) * ky
      if (sy + sh <= 0 || sy >= print.height) continue
      ctx.globalAlpha = all * a
      ctx.drawImage(print, 0, sy, print.width, sh, W / 2 - (w / 2 + pad / kx) * s, j / k, (w + (pad * 2) / kx) * s, 1 / k)
    }
  }
  return null
}
