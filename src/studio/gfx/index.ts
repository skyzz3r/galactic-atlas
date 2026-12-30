/**
 * The flat layers of a studio project: everything that is drawn over the picture of the galaxy.
 *
 * The preview and the export call the same function, so what is seen is what is exported. A frame
 * depends on its arguments alone, but for how far names have faded, which is kept in `sight.memory`.
 */
import { LAYERS, during, isKeyed, type Layer, type LayerType, type Project } from '../model.ts'
import { card, cardOf } from './card.ts'
import { crawl } from './crawl.ts'
import { AURE, BODY, Room, TITLE, css, exact, going, lerp, reader, type Frame, type Painter } from './kit.ts'
import { hud, rimOf } from './hud.ts'
import { measure, pin, pinOf, spanOf } from './map.ts'
import { choose, chooseStops, discs, labels, marks, path } from './names.ts'
import { image, logo, shape } from './shapes.ts'
import { number, text, wordsOf } from './titles.ts'
import type { Atlas, Box, Ctx, Sight } from './types.ts'

export { FONTS } from './kit.ts'

/** `region` and `event` are drawn by the engine, and so is the line of a `path`. */
const PAINT: Partial<Record<LayerType, Painter>> = { text, number, pin, labels, marks, path, measure, card, crawl, hud, logo, image, shape }
const NONE = new Set<LayerType>(['labels', 'marks', 'path', 'crawl', 'hud'])

/** Draw every flat layer that is up, bottom to top. Returns where each ended up, by layer id. The context is scaled to frame units, and cleared. */
export function paint(ctx: Ctx, project: Project, sight: Sight, atlas: Atlas): Map<string, Box> {
  const f: Frame = { project, sight, atlas, t: sight.t, taken: new Room(sight.H), named: new Set() }, out = new Map<string, Box>()
  const up = project.layers.flatMap((l) => { const d = PAINT[l.type] && during(l, sight.t); return d ? [{ l, d }] : [] }), all = (type: LayerType) => up.filter((x) => x.l.type === type).map((x) => x.l)
  // Who names what is settled first, whatever is drawn first: callouts, then the stops of routes, then the names of all the rest.
  if (up.some(({ l }) => l.type === 'labels' || l.type === 'path')) {
    discs(f)
    for (const l of all('pin')) { const p = pinOf(l, f); if (p && p.alpha > 0.01) { const [a, b, c, e] = p.boxes[p.side]; f.taken.take(a - 8, b - 6, c + 8, e + 6); f.taken.take(p.x - p.R, p.y - p.R, p.x + p.R, p.y + p.R); if (p.look === 'line') for (let i = 1; i < 12; i++) { const x = lerp(p.x, p.elbow[0], i / 12), y = lerp(p.y, p.elbow[1], i / 12); f.taken.take(x - 9, y - 9, x + 9, y + 9) } if (p.id !== null) f.named.add(p.id) } }
    for (const l of all('measure')) { const p = spanOf(l, f); if (p) for (const c of p.clear) f.taken.take(...c) }
    for (const l of all('hud')) { const { W, H } = sight, [x, y, z] = rimOf(l, f); f.taken.take(-W, -H, x, H * 2); f.taken.take(W - x, -H, W * 2, H * 2); f.taken.take(-W, -H, W * 2, y); f.taken.take(-W, H - z, W * 2, H * 2) }
    for (const l of [...all('card'), ...all('text'), ...all('number'), ...all('logo')]) {
      const v = reader(l, f.t), size = v<number>('size'), at = (v<number>('x') / 100) * sight.W, p = l.type === 'card' ? cardOf(l, f) : l.type === 'logo' ? { w: size, h: size * 0.42, x: at } : wordsOf(l, f)
      if (p && v<number>('alpha') > 0.2) { const s = v<number>('scale') / 2, x = 'cx' in p ? at + p.cx * s * 2 : p.x, y = (v<number>('y') / 100) * sight.H; f.taken.take(x - p.w * s, y - p.h * s, x + p.w * s, y + p.h * s) }
    }
    for (const l of all('path')) chooseStops(l, f)
    for (const l of all('labels')) choose(l, f)
  }
  exact(ctx)
  for (const { l, d } of up) {
    ctx.save()
    // A layer too short to arrive before it has to leave does both at once.
    if (d.b > 0) ctx.globalAlpha = d.a
    const box = PAINT[l.type]!(ctx, l, f, going(l, d))
    ctx.restore()
    if (box && !NONE.has(l.type)) out.set(l.id, box)
  }
  return out
}

/** Every value a field takes. */
const values = (l: Layer, k: string) => { const v = l.p[k] ?? (LAYERS[l.type].fields as readonly { k: string; d: unknown }[]).find((x) => x.k === k)?.d; return isKeyed(v) ? v.map((x) => (x as { v: unknown }).v) : [v] }

/** The fonts a project's layers use, as strings for document.fonts.load(), so that the caller can load them before drawing. Aurebesh is only ever there if it is installed: loading it may fail, and that is fine. */
export function fontsOf(project: Project): string[] {
  const out = new Set<string>(), add = (font: string, ...weights: (string | number)[]) => { for (const w of weights) out.add(css(font, w, 40)) }
  for (const l of project.layers) {
    if (!PAINT[l.type]) continue
    const v = reader(l, l.start), has = LAYERS[l.type].fields.some((x) => x.k === 'font')
    if (has) add(v('font'), v('weight'))
    if (l.type !== 'text' && l.type !== 'marks') add(BODY, 400, 500, 600)
    if (l.type === 'card' || l.type === 'path' || l.type === 'hud' || l.type === 'crawl') add(TITLE, 700, 800)
    if (l.type === 'card' || l.type === 'hud' || l.in.k === 'decode' || l.out.k === 'decode') add(AURE, 400)
  }
  return [...out]
}
/** The pictures a project needs: the app's own by file name, the user's by asset id. */
export function picturesOf(project: Project): string[] {
  const out = new Set<string>()
  for (const l of project.layers) {
    if (l.type === 'logo') { out.add('logo.webp'); out.add('logo-glow.webp') }
    if (l.type === 'image') for (const s of values(l, 'src')) if (typeof s === 'string' && s) out.add(s)
  }
  return [...out]
}
