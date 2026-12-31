/**
 * What a studio project is, and what it says at any moment.
 *
 * Nothing here draws or touches the page. A project is plain data: saved as it is, undone by
 * going back to an older one, and asked about any time in any order. That is what makes the
 * preview, a snapshot and an export the same picture.
 *
 * Sizes are in frame units: the short side of the frame is 1080, whatever it is exported at.
 * Places in the frame are in percent of its width and height.
 */

// -- values that may change over time -------------------------------------------------

export const EASES = {
  soft: 'Smooth', flow: 'Flow through', linear: 'Steady', in: 'Start slow', out: 'End slow', snap: 'Fast, long settle', back: 'Overshoot', hold: 'Hold, then cut',
} as const
export type Ease = keyof typeof EASES
/** How far along at `k` of the way. `flow` is worked out from the neighbours (see `num`). */
export function ease(e: Ease | undefined, k: number): number {
  k = k < 0 ? 0 : k > 1 ? 1 : k
  switch (e) {
    case 'linear': case 'flow': return k
    case 'in': return k * k * k
    case 'out': return 1 - (1 - k) ** 3
    case 'snap': return k >= 1 ? 1 : 1 - 2 ** (-9 * k) * (1 - k)
    case 'back': { const c = 1.70158, x = k - 1; return 1 + (c + 1) * x * x * x + c * x * x }
    case 'hold': return k < 1 ? 0 : 1
    default: return k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2
  }
}
/** `e` is how it leaves for the next key. */
export type Key<T = number> = { t: number; v: T; e?: Ease }
export type Anim<T = number> = T | Key<T>[]
export type Num = Anim<number>
export type Col = Anim<string>

const seek = (keys: { t: number }[], t: number) => { let a = 0, b = keys.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (keys[m].t <= t) a = m; else b = m - 1 } return a }
/** A curve through the keys that neither stops at one nor overshoots between two. */
export function flow(p0: number | null, a: number, b: number, p3: number | null, t0: number | null, ta: number, tb: number, t3: number | null, t: number) {
  const h = tb - ta, d = (b - a) / h, side = (p: number | null, tp: number | null, near: number, tn: number) => (p === null || tp === null ? d : (near - p) / (tn - tp || 1e-6))
  const slope = (x: number, y: number) => (x * y <= 0 ? 0 : (3 * x * y) / (Math.abs(x) > Math.abs(y) ? x + 2 * y : 2 * x + y))
  const ma = p0 === null ? d : slope(side(p0, t0, a, ta), d), mb = p3 === null ? d : slope(d, (p3 - b) / ((t3 as number) - tb || 1e-6)), k = (t - ta) / h, k2 = k * k, k3 = k2 * k
  return a * (2 * k3 - 3 * k2 + 1) + ma * h * (k3 - 2 * k2 + k) + b * (3 * k2 - 2 * k3) + mb * h * (k3 - k2)
}
export function num(a: Num | undefined, t: number, or = 0): number {
  if (a === undefined) return or
  if (typeof a === 'number') return a
  const n = a.length
  if (!n) return or
  if (t <= a[0].t) return a[0].v
  if (t >= a[n - 1].t) return a[n - 1].v
  const i = seek(a, t), p = a[i], q = a[i + 1]
  if (p.e === 'flow') return flow(i ? a[i - 1].v : null, p.v, q.v, i + 2 < n ? a[i + 2].v : null, i ? a[i - 1].t : null, p.t, q.t, i + 2 < n ? a[i + 2].t : null, t)
  return p.v + (q.v - p.v) * ease(p.e, (t - p.t) / (q.t - p.t))
}
const hex = (c: string) => { const s = c.replace('#', ''), f = s.length === 3 ? [...s].map((x) => x + x).join('') : s; const n = parseInt(f.slice(0, 6), 16); return Number.isNaN(n) ? [255, 255, 255] : [n >> 16, (n >> 8) & 255, n & 255] }
export function col(a: Col | undefined, t: number, or = '#ffffff'): string {
  if (a === undefined) return or
  if (typeof a === 'string') return a
  if (!a.length) return or
  if (t <= a[0].t) return a[0].v
  if (t >= a[a.length - 1].t) return a[a.length - 1].v
  const i = seek(a, t), p = a[i], q = a[i + 1], k = ease(p.e, (t - p.t) / (q.t - p.t)), x = hex(p.v), y = hex(q.v)
  return '#' + x.map((v, j) => Math.max(0, Math.min(255, Math.round(v + (y[j] - v) * k))).toString(16).padStart(2, '0')).join('')
}
export const isKeyed = (a: unknown): a is Key<never>[] => Array.isArray(a) && a.length > 0 && typeof a[0] === 'object' && a[0] !== null && 't' in a[0] && 'v' in a[0]
/** Two keys nearer than this are one. */
export const SAME = 1 / 120
/** Put a value in at `t`: over the key already there, or as a new one. */
export function keyed<T>(a: Anim<T>, t: number, v: T, e?: Ease): Key<T>[] {
  const keys = isKeyed(a) ? (a as Key<T>[]) : [], at = keys.find((k) => Math.abs(k.t - t) < SAME)
  if (at) return keys.map((k) => (k === at ? { ...k, v, e: e ?? k.e } : k))
  const before = [...keys].reverse().find((k) => k.t < t)
  return [...keys, { t, v, e: e ?? before?.e ?? 'soft' }].sort((p, q) => p.t - q.t)
}

// -- the camera ------------------------------------------------------------------------

/** Where the camera looks (x, y, z), from which side (az, pol, radians), how far off (d), its roll and field of view (degrees). */
export type Pose = { x: number; y: number; z: number; az: number; pol: number; d: number; roll: number; fov: number }
/** How the camera gets to a key from the one before. */
export type Via =
  | { k: 'move' }
  | { k: 'cut' }
  /** Hyperspace: the whole time between the keys is the jump. */
  | { k: 'jump' }
  /** Along a named route's own line. `chase` 0..1: how far it turns to look down the lane. */
  | { k: 'route'; n: number; chase: number }
  /** Along the lanes that lead from the one world to the other. */
  | { k: 'lanes'; chase: number }
  /** A cut hidden in a fade, a flash or a whip, `d` seconds long. */
  | { k: 'dip' | 'flash' | 'whip'; d: number }
export type CamKey = { t: number; pose: Pose; e?: Ease; via?: Via; /** The world it is beside, if any: that one gets its moons, suns and ships. */ on?: number | null }

// -- the scene ---------------------------------------------------------------------------

/** One adjustable thing. `d` is what it is until someone changes it. */
export type Prop = { k: string; label: string; g: string; min: number; max: number; d: number; step?: number; unit?: string; tip?: string }
const p = (g: string, k: string, label: string, min: number, max: number, d: number, more: Partial<Prop> = {}): Prop => ({ g, k, label, min, max, d, ...more })
/** Every number of the picture itself. Each can be animated. */
export const SCENE = [
  p('Map', 'worlds', 'Worlds', 0, 1, 1), p('Map', 'others', 'Worlds outside the spotlight', 0, 1, 1, { tip: 'Choose who is in the spotlight under Style' }),
  p('Map', 'size', 'World size', 0.3, 4, 1), p('Map', 'dots', 'Smallest world on screen', 0, 3, 1),
  p('Map', 'lanes', 'Hyperlanes', 0, 2, 1), p('Map', 'laneW', 'Lane width', 0.3, 5, 1),
  p('Map', 'borders', 'Region borders', 0, 2, 1), p('Map', 'borderW', 'Border width', 0.3, 5, 1), p('Map', 'borderGlow', 'Border glow', 0, 3, 1),
  p('Map', 'names', 'Region names', 0, 2, 1), p('Map', 'grid', 'Grid', 0, 3, 1),
  p('Space', 'galaxy', 'Galaxy light', 0, 3, 1), p('Space', 'stars', 'Stars', 0, 3, 1), p('Space', 'gas', 'Clouds and far galaxies', 0, 4, 1), p('Space', 'far', 'Neighbour galaxies and outer arms', 0, 3, 1), p('Space', 'nebulae', 'Nebulae', 0, 3, 1),
  p('Beside a world', 'suns', 'Suns', 0, 3, 1), p('Beside a world', 'moons', 'Moons', 0, 1, 1), p('Beside a world', 'ships', 'Ships and traffic', 0, 1, 1),
  p('Light', 'exposure', 'Exposure', -4, 4, 0, { unit: 'EV' }), p('Light', 'contrast', 'Contrast', -1, 1, 0), p('Light', 'fade', 'Lifted blacks', 0, 1, 0),
  p('Light', 'sat', 'Saturation', 0, 2, 1), p('Light', 'temp', 'Warmth', -1, 1, 0), p('Light', 'tint', 'Green to magenta', -1, 1, 0), p('Light', 'split', 'Split toning', 0, 1, 0), p('Light', 'lut', 'LUT strength', 0, 1, 1),
  p('Light', 'bloom', 'Glow', 0, 2, 0.42), p('Light', 'streak', 'Anamorphic streaks', 0, 2, 0),
  p('Lens', 'dof', 'Depth of field', 0, 1, 0), p('Lens', 'focus', 'Focus, near to far', -1, 1, 0), p('Lens', 'edge', 'Speed blur', 0, 1, 0), p('Lens', 'aberr', 'Colour fringes', 0, 12, 1),
  p('Lens', 'vignette', 'Vignette', 0, 2, 1), p('Lens', 'grain', 'Film grain', 0, 6, 1), p('Lens', 'sharp', 'Sharpen', 0, 1, 0),
  p('Hologram', 'holo', 'Hologram', 0, 1, 0), p('Hologram', 'lines', 'Scan lines', 0, 1, 0.6), p('Hologram', 'glitch', 'Interference', 0, 1, 0),
  p('Frame', 'sx', 'Subject left or right', -50, 50, 0, { unit: '%' }), p('Frame', 'sy', 'Subject up or down', -50, 50, 0, { unit: '%' }), p('Frame', 'cover', 'Fade to colour', 0, 1, 0),
  p('Frame', 'shake', 'Handheld shake', 0, 2, 0), p('Frame', 'bars', 'Cinema bars', 0, 1, 0, { tip: '1 is 2.39 to 1' }),
] as const satisfies readonly Prop[]
export type SceneKey = string
export const sceneProp = new Map<string, Prop>(SCENE.map((s) => [s.k, s]))

/** What is chosen rather than tuned. Not animated. */
export type Style = {
  /** Behind the map. `clear` exports with transparency. */
  back: 'space' | 'clear' | 'color'; backColor: string
  /** The sky of a region wherever the camera is, or null to follow it. */
  mood: string | null
  /** Lit; everything else is `others`. Empty means all. */
  spot: { regions: string[]; ids: number[] }
  laneColor: string | null; borderColor: string | null; gridColor: string | null
  /** Speed of the pulses on the lanes, and of the world's own clock: turning worlds, moons, ships. */
  flow: number; rate: number
  /** Seconds the world's clock starts at: other sides of planets, other places for ships. */
  epoch: number
  /** Other worlds shrink beside the one you are at, as on the map. */
  shrink: boolean
  /** Lanes, borders, grid and names step back as the camera comes down. */
  recede: boolean
  shadow: string; light: string; holo: string; cover: string
  /** Slow turn round the subject, degrees a second. */
  drift: number; shakeRate: number
  /** Asset id of a .cube file. */
  lut: string | null
}
export const STYLE: Style = { back: 'space', backColor: '#00b140', mood: null, spot: { regions: [], ids: [] }, laneColor: null, borderColor: null, gridColor: null, flow: 1, rate: 1, epoch: 20, shrink: true, recede: true, shadow: '#1b3a6b', light: '#ffb56b', holo: '#5fc8ff', cover: '#000000', drift: 0, shakeRate: 1, lut: null }

/** One world, dressed for this project only. What is missing stays as it is on the map. */
export type WorldStyle = { size?: number; hide?: boolean; name?: string; c?: [string, string, string, string]; a?: string; /** Sea, ice, cloud, city, lava, crater, ring, roughness. */ p?: number[]; t?: 0 | 1 | 2; density?: number }

// -- layers --------------------------------------------------------------------------------

/** A place on the map that a layer can hang on to. */
export type Spot = { id: number } | { x: number; z: number }

/** One field of a layer. `anim`: it can carry keys. */
export type Field = {
  k: string; label: string; d: unknown; g?: string; anim?: boolean
  kind: 'num' | 'color' | 'text' | 'long' | 'pick' | 'many' | 'flag' | 'font' | 'world' | 'worlds' | 'route' | 'region' | 'image'
  min?: number; max?: number; step?: number; unit?: string; of?: readonly (readonly [string, string])[]
  /** Only shown while this other field has one of these values. */
  when?: [string, ...unknown[]]
}
const n = (k: string, label: string, min: number, max: number, d: number, more: Partial<Field> = {}): Field => ({ k, label, kind: 'num', min, max, d, anim: true, ...more })
const c = (k: string, label: string, d: string, more: Partial<Field> = {}): Field => ({ k, label, kind: 'color', d, anim: true, ...more })
const f = (k: string, label: string, kind: Field['kind'], d: unknown, more: Partial<Field> = {}): Field => ({ k, label, kind, d, ...more })
const pick = (k: string, label: string, of: Record<string, string>, d: string, more: Partial<Field> = {}): Field => ({ k, label, kind: 'pick', of: Object.entries(of), d, ...more })

/** Where a flat layer stands. x and y are percent of the frame and place its middle (or the edge its text is aligned to). */
const PLACE = (x: number, y: number): Field[] => [n('x', 'Across', -50, 150, x, { g: 'Place', unit: '%' }), n('y', 'Down', -50, 150, y, { g: 'Place', unit: '%' }), n('scale', 'Scale', 0.05, 6, 1, { g: 'Place', step: 0.01 }), n('rot', 'Turn', -180, 180, 0, { g: 'Place', unit: '°' }), n('alpha', 'Opacity', 0, 1, 1, { g: 'Place', step: 0.01 })]
const TYPE = (font: string, size: number, weight: string, color: string): Field[] => [f('font', 'Font', 'font', font, { g: 'Type' }), n('size', 'Size', 8, 400, size, { g: 'Type' }), pick('weight', 'Weight', { 400: 'Regular', 500: 'Medium', 700: 'Bold', 800: 'Heavy' }, weight, { g: 'Type' }), n('track', 'Letter spacing', -10, 60, 0, { g: 'Type' }), c('color', 'Colour', color, { g: 'Type' })]
/** Shapes that have a body to fill, and those that have an outline. */
const BODY: Field['when'] = ['look', 'rect', 'cut', 'ring', 'arrow', 'scrim'], EDGE: Field['when'] = ['look', 'rect', 'cut', 'line', 'ring', 'arrow']
const ANCHOR = { center: 'Centre', left: 'Left', right: 'Right' }
export const FACTS = { type: 'Kind of world', region: 'Region', sector: 'Sector', grid: 'Grid square', distance: 'Distance from the Core', suns: 'Suns', moons: 'Moons', climate: 'Climate', terrain: 'Terrain', species: 'Species', population: 'Population', diameter: 'Diameter', day: 'Day', year: 'Year', gravity: 'Gravity', routes: 'Trade routes' }

export const LAYERS = {
  text: { label: 'Text', group: 'Titles', fields: [
    f('text', 'Text', 'long', 'Your title'), pick('align', 'Align', ANCHOR, 'center', { g: 'Type' }), ...TYPE('Serif Gothic', 96, '800', '#f5ebcd'), n('lead', 'Line height', 0.7, 2.5, 1.08, { g: 'Type', step: 0.01 }), f('caps', 'Capitals', 'flag', false, { g: 'Type' }), n('wrap', 'Wrap at', 0, 100, 0, { g: 'Type', unit: '%', anim: false }),
    n('glow', 'Glow', 0, 1, 0, { g: 'Finish' }), n('shadow', 'Shadow', 0, 1, 0.5, { g: 'Finish' }), n('line', 'Outline', 0, 20, 0, { g: 'Finish' }), c('lineColor', 'Outline colour', '#000000', { g: 'Finish' }), f('hollow', 'Outline only', 'flag', false, { g: 'Finish' }),
    pick('plate', 'Behind it', { none: 'Nothing', bar: 'Bar', cut: 'Cut-corner plate', tab: 'Red tab', line: 'Line under' }, 'none', { g: 'Finish' }), c('plateColor', 'Plate colour', '#0a0c0f', { g: 'Finish', when: ['plate', 'bar', 'cut', 'tab', 'line'] }), n('plateAlpha', 'Plate opacity', 0, 1, 0.82, { g: 'Finish', when: ['plate', 'bar', 'cut', 'tab', 'line'] }), ...PLACE(50, 50)] },
  number: { label: 'Counting number', group: 'Titles', fields: [
    n('from', 'From', -1e6, 1e7, 0, { anim: false }), n('to', 'To', -1e6, 1e7, 41600, { anim: false }), n('count', 'Counts for', 0.1, 20, 2, { unit: 's', anim: false }), n('places', 'Decimals', 0, 4, 0, { step: 1, anim: false }), f('before', 'Before it', 'text', ''), f('after', 'After it', 'text', ''), f('note', 'Line under it', 'text', 'light years from the Core'),
    pick('align', 'Align', ANCHOR, 'center', { g: 'Type' }), ...TYPE('Serif Gothic', 150, '800', '#f5ebcd'), n('glow', 'Glow', 0, 1, 0, { g: 'Finish' }), n('shadow', 'Shadow', 0, 1, 0.5, { g: 'Finish' }), ...PLACE(50, 50)] },
  crawl: { label: 'Opening crawl', group: 'Titles', fields: [f('title', 'Title', 'long', 'Episode\nTHE OUTER RIM'), f('text', 'Text', 'long', 'It is a period of unrest. Far from the bright worlds of the Core, a desert planet turns under two suns.\n\nFew charts agree on where it lies. This one does.'), c('color', 'Colour', '#ffd81f'), n('size', 'Size', 20, 120, 58, { anim: false }), n('tilt', 'Lean', 0.1, 1, 0.62, { step: 0.01 }), n('alpha', 'Opacity', 0, 1, 1)] },
  pin: { label: 'Callout on a world', group: 'On the map', fields: [
    f('at', 'World', 'world', null), f('text', 'Name', 'text', '', { g: 'Type' }), f('sub', 'Second line', 'text', '', { g: 'Type' }),
    pick('look', 'Style', { line: 'Leader line', tag: 'Lane sign', bracket: 'Targeting brackets', ring: 'Pulse ring', dot: 'Dot and name', plain: 'Name only' }, 'line'), n('dx', 'Label across', -60, 60, 14, { unit: '%', when: ['look', 'line'] }), n('dy', 'Label down', -60, 60, -12, { unit: '%', when: ['look', 'line'] }),
    ...TYPE('Serif Gothic', 44, '700', '#f5ebcd'), c('accent', 'Line colour', '#ffd81f'), n('ring', 'Ring size', 0.5, 6, 1.35, { step: 0.05 }), f('behind', 'Hide behind planets', 'flag', true), n('alpha', 'Opacity', 0, 1, 1), n('scale', 'Scale', 0.1, 5, 1)] },
  labels: { label: 'World names', group: 'On the map', fields: [
    pick('which', 'Which', { auto: 'Best known, as many as fit', route: 'Stops of a route', region: 'Best known in a region', list: 'Chosen worlds' }, 'auto'), f('route', 'Route', 'route', 1, { when: ['which', 'route'] }), f('region', 'Region', 'region', 'Core', { when: ['which', 'region'] }), f('ids', 'Worlds', 'worlds', [], { when: ['which', 'list'] }),
    n('many', 'How many', 0, 1, 0.5, { step: 0.01 }), ...TYPE('Libre Franklin', 22, '500', '#d9dee6'), c('big', 'Colour of the famous', '#ffdfb0', { g: 'Type' }), f('caps', 'Capitals', 'flag', false, { g: 'Type' }), n('alpha', 'Opacity', 0, 1, 1)] },
  marks: { label: 'Grid letters', group: 'On the map', fields: [...TYPE('Libre Franklin', 20, '500', '#acc2da'), n('alpha', 'Opacity', 0, 1, 0.75)] },
  path: { label: 'Route or path', group: 'On the map', fields: [
    pick('of', 'Follow', { route: 'A trade route', lanes: 'The lanes between worlds', straight: 'Straight between worlds' }, 'route'), f('route', 'Route', 'route', 1, { when: ['of', 'route'] }), f('ids', 'Worlds, in order', 'worlds', [], { when: ['of', 'lanes', 'straight'] }),
    n('draw', 'Drawn', 0, 1, 1, { step: 0.01 }), n('tail', 'Wiped from the start', 0, 1, 0, { step: 0.01 }), c('color', 'Colour', '#ffd21f'), n('width', 'Width', 0.2, 6, 1, { step: 0.05 }), n('flow', 'Moving light', 0, 5, 1.6, { anim: false }), f('stops', 'Name the stops', 'flag', true), n('alpha', 'Brightness', 0, 3, 1)] },
  region: { label: 'Region highlight', group: 'On the map', fields: [f('region', 'Region', 'region', 'Outer Rim Territories'), c('color', 'Colour', '#3f9cf5'), n('fill', 'Fill', 0, 1, 0.22, { step: 0.01 }), n('edge', 'Border', 0, 3, 1.4), n('hatch', 'Hatching', 0, 1, 0, { step: 0.01 })] },
  measure: { label: 'Distance between worlds', group: 'On the map', fields: [f('a', 'From', 'world', null), f('b', 'To', 'world', null), pick('unit', 'Shown in', { ly: 'Light years', sq: 'Grid squares', none: 'No number' }, 'ly'), n('draw', 'Drawn', 0, 1, 1, { step: 0.01 }), n('bow', 'Bend', -1, 1, 0.2, { step: 0.01 }), ...TYPE('Serif Gothic', 40, '700', '#f5ebcd'), c('accent', 'Line colour', '#4bd5ee'), n('alpha', 'Opacity', 0, 1, 1)] },
  card: { label: 'Facts card', group: 'Interface', fields: [
    f('at', 'World', 'world', null), pick('look', 'Style', { tile: 'Databank tile', screen: 'Readout screen', lower: 'Lower third', bare: 'Text only' }, 'tile'), f('text', 'Title', 'text', ''), f('sub', 'Line under it', 'text', ''), f('facts', 'Facts', 'many', ['region', 'distance', 'climate', 'terrain'], { of: Object.entries(FACTS) }), f('prose', 'Paragraph', 'long', ''),
    n('width', 'Width', 200, 1400, 460), n('size', 'Text size', 10, 80, 22), c('color', 'Text colour', '#f5ebcd'), c('accent', 'Outline colour', '#d9c48a'), c('back', 'Background', '#05070a', { when: ['look', 'tile', 'screen', 'lower'] }), n('backAlpha', 'Background opacity', 0, 1, 0.86), f('script', 'Aurebesh accents', 'flag', true), ...PLACE(20, 60)] },
  hud: { label: 'Interface frame', group: 'Interface', fields: [
    pick('look', 'Style', { atlas: 'Atlas glass', target: 'Targeting computer', corners: 'Corners only', scope: 'Round scope', bridge: 'Ship\u2019s bridge' }, 'atlas'), c('color', 'Colour', '#cfe9f0'), c('accent', 'Signal colour', '#ff3b30'), n('weight', 'Line weight', 0.3, 5, 1), n('inset', 'Margin', 0, 20, 1.6, { unit: '%' }), f('scales', 'Moving scales', 'flag', true), f('ticks', 'Fine marks', 'flag', true), f('read', 'Readouts', 'flag', false), n('glow', 'Glow', 0, 1, 0.5), n('alpha', 'Opacity', 0, 1, 1)] },
  logo: { label: 'Atlas badge', group: 'Interface', fields: [n('size', 'Width', 40, 1400, 260), n('glow', 'Glow', 0, 1, 0.6), ...PLACE(50, 10)] },
  image: { label: 'Picture', group: 'Shapes and pictures', fields: [f('src', 'Picture', 'image', null), n('size', 'Width', 10, 4000, 500), n('round', 'Round corners', 0, 1, 0, { step: 0.01 }), n('glow', 'Glow', 0, 1, 0), f('at', 'Pin to a world', 'world', null), ...PLACE(50, 50)] },
  shape: { label: 'Shape', group: 'Shapes and pictures', fields: [
    pick('look', 'Shape', { rect: 'Rectangle', cut: 'Cut-corner plate', line: 'Line', ring: 'Ring', arrow: 'Arrow', scrim: 'Shade from an edge' }, 'cut'), pick('side', 'Edge', { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' }, 'left', { when: ['look', 'scrim'] }),
    n('w', 'Width', 0, 4000, 600), n('h', 'Height', 0, 4000, 300, { when: BODY }), c('color', 'Fill', '#05070a', { when: BODY }), n('fill', 'Fill opacity', 0, 1, 0.8, { step: 0.01, when: BODY }), c('lineColor', 'Outline', '#cfe9f0', { when: EDGE }), n('line', 'Outline width', 0, 40, 2, { when: EDGE }), n('draw', 'Outline drawn', 0, 1, 1, { step: 0.01, when: EDGE }), ...PLACE(50, 50)] },
  event: { label: 'Ships and creatures', group: 'Scene', fields: [
    pick('of', 'What', { pod: 'Purrgil pod', fleet: 'Warships arrive', battle: 'Far battle', fly: 'Ship flies past' }, 'pod'), pick('ship', 'Ship', { venator: 'Venator', munificent: 'Munificent', cr90: 'CR90 corvette', hammerhead: 'Hammerhead', gr75: 'GR-75 transport', u55: 'U-55 loadlifter', nu: 'Nu shuttle', purrgil: 'Purrgil' }, 'venator', { when: ['of', 'fly'] }),
    n('size', 'Size', 0.05, 6, 1, { anim: false, step: 0.05 }), n('seed', 'Variation', 1, 99, 7, { step: 1, anim: false, when: ['of', 'pod', 'fleet', 'battle'] }), n('fx', 'From, across', -150, 250, -30, { unit: '%', when: ['of', 'fly'], anim: false }), n('fy', 'From, down', -150, 250, 70, { unit: '%', when: ['of', 'fly'], anim: false }), n('tx', 'To, across', -150, 250, 130, { unit: '%', when: ['of', 'fly'], anim: false }), n('ty', 'To, down', -150, 250, 30, { unit: '%', when: ['of', 'fly'], anim: false }), n('near', 'Distance from the camera', 0.05, 3, 0.5, { when: ['of', 'fly'], anim: false, step: 0.01 })] },
} as const satisfies Record<string, { label: string; group: string; fields: Field[] }>
export type LayerType = keyof typeof LAYERS
export const fieldsOf = (t: LayerType): readonly Field[] => LAYERS[t].fields

export const MOVES = { none: 'None', fade: 'Fade', rise: 'Rise', drop: 'Drop', left: 'Slide from the left', right: 'Slide from the right', scale: 'Grow', wipe: 'Wipe', blur: 'Focus', type: 'Type on', decode: 'Translate from Aurebesh', draw: 'Draw the lines', flicker: 'Flicker on' } as const
export type Move = { k: keyof typeof MOVES; d: number }
export type Layer = { id: string; type: LayerType; name: string; start: number; end: number; in: Move; out: Move; off?: boolean; lock?: boolean; /** Values by field name. A field that is not here has its default. Keys are timed from the layer's start. */ p: Record<string, unknown> }

/** A field's value at project time `t`. */
export function val(l: Layer, k: string, t: number): never {
  const v = l.p[k] ?? fieldsOf(l.type).find((x) => x.k === k)?.d
  return (isKeyed(v) ? (typeof (v[0] as Key<unknown>).v === 'number' ? num(v as unknown as Key[], t - l.start) : col(v as unknown as Key<string>[], t - l.start)) : v) as never
}
/** Is it on the screen, and how far in and out: `a` runs 0 to 1 as it arrives, `b` 0 to 1 as it leaves. */
export function during(l: Layer, t: number): { a: number; b: number; t: number } | null {
  if (l.off || t < l.start - 1e-6 || t >= l.end - 1e-6) return null
  const len = l.end - l.start, i = l.in.k === 'none' ? 0 : Math.min(l.in.d, len), o = l.out.k === 'none' ? 0 : Math.min(l.out.d, len)
  return { t: t - l.start, a: i > 0 ? Math.min(1, (t - l.start) / i) : 1, b: o > 0 ? Math.max(0, 1 - (l.end - t) / o) : 0 }
}

// -- sound, and the whole thing ------------------------------------------------------------

/** `from`: seconds into the file that it starts playing. */
export type Sound = { id: string; name: string; src: string; start: number; end: number; from: number; gain: Num; fadeIn: number; fadeOut: number; off?: boolean }
export type Mark = { t: number; name: string }
export type Project = { v: 1; id: string; name: string; w: number; h: number; fps: number; dur: number; cam: CamKey[]; scene: Record<string, Num>; style: Style; worlds: Record<string, WorldStyle>; layers: Layer[]; sounds: Sound[]; marks: Mark[] }

export const uid = () => Math.random().toString(36).slice(2, 10)
export const FRAMES: { label: string; for: string; w: number; h: number }[] = [
  { label: '16:9', for: 'YouTube, TV', w: 1920, h: 1080 }, { label: '9:16', for: 'Shorts, Reels, TikTok', w: 1080, h: 1920 }, { label: '1:1', for: 'Square post', w: 1080, h: 1080 }, { label: '4:5', for: 'Instagram', w: 1080, h: 1350 }, { label: '21:9', for: 'Cinema', w: 2560, h: 1080 }, { label: '4:3', for: 'Classic', w: 1440, h: 1080 },
]
export const HOME: Pose = { x: -4, y: 0, z: 5, az: 0, pol: Math.atan2(0.56, 0.83), d: 262, roll: 0, fov: 42 }
export const blank = (): Project => ({ v: 1, id: uid(), name: 'Untitled', w: 1920, h: 1080, fps: 30, dur: 10, cam: [{ t: 0, pose: { ...HOME }, on: null }], scene: {}, style: structuredClone(STYLE), worlds: {}, layers: [], sounds: [], marks: [] })
export const scene = (q: Project, k: string, t: number) => num(q.scene[k], t, sceneProp.get(k)!.d)

export function layer(type: LayerType, start: number, len: number, p: Record<string, unknown> = {}, more: Partial<Layer> = {}): Layer {
  const quick = type === 'labels' || type === 'marks' || type === 'path' || type === 'region' || type === 'event'
  return { id: uid(), type, name: '', start, end: start + len, in: { k: quick ? 'fade' : 'fade', d: 0.6 }, out: { k: 'fade', d: 0.4 }, p, ...more }
}
/** What to call a layer that has no name of its own. */
export function titleOf(l: Layer, world: (id: number) => string | undefined): string {
  if (l.name) return l.name
  const at = l.p.at as Spot | null | undefined, t = String(l.p.text ?? '').split('\n')[0].trim()
  if (l.type === 'text') return t || 'Text'
  if (l.type === 'pin' || l.type === 'card') { const n = t || (at && 'id' in at && world(at.id)); return n ? `${l.type === 'pin' ? 'Callout' : 'Facts'}: ${n}` : LAYERS[l.type].label }
  if (l.type === 'region') return String(l.p.region ?? '') || 'Region'
  return LAYERS[l.type].label
}

const HEX = /^#[\da-f]{3,8}$/i, finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
/** Can this be the value of that field? A project may come from a stranger's link. */
function fits(f: Field, v: unknown): boolean {
  if (isKeyed(v)) return !!f.anim && (v as Key<unknown>[]).every((k) => k && finite(k.t) && !isKeyed(k.v) && fits(f, k.v))
  switch (f.kind) {
    case 'num': case 'route': return finite(v)
    case 'color': return typeof v === 'string' && HEX.test(v)
    case 'flag': return typeof v === 'boolean'
    case 'worlds': return Array.isArray(v) && v.every(finite)
    case 'many': return Array.isArray(v) && v.every((x) => typeof x === 'string')
    case 'world': { const s = v as { id?: unknown; x?: unknown; z?: unknown } | null; return s === null || (typeof s === 'object' && (finite(s.id) || (finite(s.x) && finite(s.z)))) }
    case 'image': return v === null || typeof v === 'string'
    // A choice that is no longer there, such as a ship that was taken out, falls back to the default.
    case 'pick': return !!f.of?.some(([k]) => k === v)
    default: return typeof v === 'string'
  }
}
const NULLS = ['mood', 'laneColor', 'borderColor', 'gridColor', 'lut']
const styled = (k: string, v: unknown) => { const d = STYLE[k as keyof Style]; return (v === null && NULLS.includes(k)) || (k === 'back' ? ['space', 'clear', 'color'].includes(v as string) : k === 'mood' || k === 'lut' ? typeof v === 'string' : typeof d === 'number' ? finite(v) : typeof d === 'boolean' ? typeof v === 'boolean' : typeof v === 'string' && HEX.test(v)) }
const DRESS: Record<keyof WorldStyle, (v: unknown) => boolean> = { size: finite, density: finite, hide: (v) => typeof v === 'boolean', name: (v) => typeof v === 'string', t: (v) => v === 0 || v === 1 || v === 2, a: (v) => v === '' || (typeof v === 'string' && HEX.test(v)), c: (v) => Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === 'string' && HEX.test(x)), p: (v) => Array.isArray(v) && v.length === 8 && v.every(finite) }
const only = (o: unknown, ok: (k: string, v: unknown) => boolean) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => ok(k, v)))
const WAYS = ['move', 'cut', 'jump', 'route', 'lanes', 'dip', 'flash', 'whip'], wayOk = (v: Via | undefined) => !!v && WAYS.includes(v.k) && Object.values(v).every((x) => typeof x === 'string' || finite(x))

/** Read a project somebody saved. Whatever is missing or wrong falls back to its default; only something that is no project at all is refused. */
export function read(raw: unknown): Project {
  const r = raw as Partial<Project> | null
  if (!r || typeof r !== 'object' || r.v !== 1 || !Array.isArray(r.cam) || !Array.isArray(r.layers)) throw new Error('This is not a studio project.')
  const b = blank(), ok = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or), list = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : [])
  const keys = (v: unknown): Num | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : isKeyed(v) ? (v as unknown as Key[]).filter((k) => Number.isFinite(k.t) && Number.isFinite(k.v)).sort((x, y) => x.t - y.t) : undefined)
  const cam = r.cam.filter((k) => k && Number.isFinite(k.t) && k.pose && Object.keys(HOME).every((x) => Number.isFinite(k.pose[x as keyof Pose]))).sort((x, y) => x.t - y.t).map(({ t, pose, e, via, on }) => ({ t, pose, ...(e && e in EASES ? { e } : {}), ...(wayOk(via) ? { via } : {}), on: finite(on) ? on : null }))
  const spot = r.style?.spot as Partial<Style['spot']> | undefined
  return {
    v: 1, id: typeof r.id === 'string' ? r.id : b.id, name: typeof r.name === 'string' ? r.name.slice(0, 200) : b.name,
    w: Math.round(ok(r.w, 16, 8192, b.w) / 2) * 2, h: Math.round(ok(r.h, 16, 8192, b.h) / 2) * 2, fps: ok(r.fps, 1, 240, b.fps), dur: ok(r.dur, 0.1, 3600, b.dur), cam: cam.length ? cam : b.cam,
    scene: Object.fromEntries(Object.entries(r.scene ?? {}).flatMap(([k, v]) => { const a = keys(v); return sceneProp.has(k) && a !== undefined ? [[k, a]] : [] })),
    style: { ...b.style, ...only(r.style, (k, v) => k in STYLE && k !== 'spot' && styled(k, v)), spot: { regions: list<string>(spot?.regions).filter((x) => typeof x === 'string'), ids: list<number>(spot?.ids).filter(finite) } },
    worlds: Object.fromEntries(Object.entries(r.worlds && typeof r.worlds === 'object' ? r.worlds : {}).filter(([k]) => finite(+k)).map(([k, w]) => [k, only(w, (x, v) => x in DRESS && DRESS[x as keyof WorldStyle](v))])),
    layers: list<Layer>(r.layers).filter((l) => l && l.type in LAYERS && Number.isFinite(l.start) && Number.isFinite(l.end)).map((l) => ({ ...l, id: String(l.id ?? uid()), name: String(l.name ?? ''), in: { k: l.in?.k in MOVES ? l.in.k : 'fade', d: ok(l.in?.d, 0, 60, 0.6) }, out: { k: l.out?.k in MOVES ? l.out.k : 'fade', d: ok(l.out?.d, 0, 60, 0.4) }, p: only(l.p, (k, v) => { const f = fieldsOf(l.type).find((x) => x.k === k); return !!f && fits(f, v) }) })),
    sounds: list<Sound>(r.sounds).filter((s) => s && typeof s.src === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end)), marks: list<Mark>(r.marks).filter((m) => m && Number.isFinite(m.t)).map((m) => ({ t: m.t, name: String(m.name ?? '') })),
  }
}
