/**
 * Ready-made things: camera shots, whole compositions, looks.
 *
 * Each only writes ordinary keys, layers and numbers into a project, so whatever comes out can
 * be taken apart and changed like anything made by hand. All of them fit themselves to the
 * shape of the frame.
 */
import type { Lanes, Planet, RegionShape } from '../types.ts'
import { shortName } from '../regions.ts'
import { eyeOf, takeAt } from './camera.ts'
import { blank, fieldsOf, HOME, layer, SCENE, STYLE, uid, type CamKey, type Layer, type Pose, type Project, type Style, type Via } from './model.ts'

/** What the recipes know about the map. */
export type Ground = { planets: Planet[]; lanes: Lanes; regions: RegionShape[]; core: [number, number]; radius: (id: number) => number }
/** What a recipe is about. */
export type About = { id: number | null; to: number | null; route: number; region: string }

const TAN = Math.tan((21 * Math.PI) / 180)
const wide = (p: { w: number; h: number }) => p.w / p.h
/** Farther back in a tall frame, whose width is what runs out. */
const back = (p: { w: number; h: number }) => Math.max(1, 1.45 / wide(p))
export const home = (p: { w: number; h: number }): Pose => ({ ...HOME, d: HOME.d * back(p) })
const world = (g: Ground, id: number) => g.planets.find((p) => p.id === id)!

/** Beside a world: on its lit side, high enough to see the lanes lie flat. `fill`: how much of the frame it takes. */
export function stand(g: Ground, p: { w: number; h: number }, id: number, fill = 0.45): Pose {
  const w = world(g, id), sun = Math.atan2(g.core[1] - w.z, g.core[0] - w.x) + 1.35, ringed = (w.look?.p[6] ?? 0) > 0, plain = !w.kind || w.kind === 'world', r = plain ? g.radius(id) : w.kind === 'nebula' ? 0.95 : 0.5
  return { x: w.x, y: 0, z: w.z, az: Math.atan2(Math.cos(sun), Math.sin(sun)), pol: 0.99, d: (r / (TAN * Math.min(fill, fill * 1.35 * wide(p)))) * (ringed ? 1.5 : 1), roll: 0, fov: 42 }
}
/** High enough to take in a set of points. */
export function over(p: { w: number; h: number }, pts: number[], least = 24): Pose {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity
  for (let i = 0; i < pts.length; i += 2) { a = Math.min(a, pts[i]); b = Math.max(b, pts[i]); c = Math.min(c, pts[i + 1]); d = Math.max(d, pts[i + 1]) }
  return { ...HOME, x: (a + b) / 2, z: (c + d) / 2 + (d - c) * 0.06, d: Math.max(least, (b - a) / (wide(p) * 0.6), (d - c) * 1.45) }
}
/** The turn of `az` that is nearest to `near`. */
const close = (az: number, near: number) => near + Math.atan2(Math.sin(az - near), Math.cos(az - near))

// -- shots ------------------------------------------------------------------------------------

type Room = { p: Project; g: Ground; a: About }
export type Shot = { k: string; label: string; tip: string; for: 'world' | 'map' | 'route' | 'region'; len: number; keys: (r: Room, len: number) => CamKey[] }
const ofWorld = (k: string, label: string, tip: string, len: number, f: (s: Pose, r: Room) => [Pose, Pose, CamKey['e']?]): Shot => ({ k, label, tip, for: 'world', len, keys: (r, n) => { const id = r.a.id!, [x, y, e] = f(stand(r.g, r.p, id), r); return [{ t: 0, pose: x, on: id, e: e ?? 'soft' }, { t: n, pose: y, on: id }] } })
const ofMap = (k: string, label: string, tip: string, len: number, f: (s: Pose, r: Room) => [Pose, Pose, CamKey['e']?]): Shot => ({ k, label, tip, for: 'map', len, keys: (r, n) => { const [x, y, e] = f(home(r.p), r); return [{ t: 0, pose: x, on: null, e: e ?? 'soft' }, { t: n, pose: y, on: null }] } })

export const SHOTS: Shot[] = [
  ofWorld('orbit', 'Orbit', 'A slow, even turn round the world', 8, (s) => [{ ...s, az: s.az - 0.45 }, { ...s, az: s.az + 0.55 }, 'linear']),
  ofWorld('push', 'Push in', 'From a distance to close by', 6, (s) => [{ ...s, d: s.d * 3.2, az: s.az - 0.3, pol: 0.86 }, { ...s, d: s.d * 0.92 }]),
  ofWorld('pull', 'Pull out', 'Away from the world, until its neighbours show', 6, (s) => [{ ...s, d: s.d * 0.86 }, { ...s, d: s.d * 6.5, az: s.az + 0.35, pol: 0.82 }]),
  ofWorld('rise', 'Rise', 'From level with the lanes to high above', 6, (s) => [{ ...s, pol: 1.47, d: s.d * 0.95 }, { ...s, pol: 0.62, d: s.d * 1.25, az: s.az + 0.25 }]),
  ofWorld('dawn', 'Dawn', 'Out of the night side into the light', 7, (s) => [{ ...s, az: s.az + 2.5, pol: 1.25, d: s.d * 0.8 }, { ...s, az: s.az + 0.75, pol: 1.12, d: s.d * 0.92 }]),
  ofWorld('skim', 'Skim', 'Low and near, with a wide lens', 6, (s) => [{ ...s, d: s.d * 0.62, pol: 1.46, az: s.az - 0.5, fov: 58, roll: -7 }, { ...s, d: s.d * 0.58, pol: 1.38, az: s.az + 0.35, fov: 58, roll: 4 }, 'linear']),
  ofWorld('pass', 'Fly past', 'The world slides through the frame', 6, (s) => { const c = Math.cos(s.az) * s.d * 0.42, n = -Math.sin(s.az) * s.d * 0.42; return [{ ...s, x: s.x - c, z: s.z - n, d: s.d * 1.05, roll: -4, pol: 1.15 }, { ...s, x: s.x + c, z: s.z + n, d: s.d * 0.95, roll: 4, pol: 1.05 }, 'linear'] }),
  ofWorld('above', 'Straight down', 'From right above, turning slowly', 7, (s) => [{ ...s, pol: 0.02, d: s.d * 1.5, az: s.az - 0.3 }, { ...s, pol: 0.02, d: s.d * 1.2, az: s.az + 0.3 }, 'linear']),
  { k: 'fall', label: 'From the galaxy down', tip: 'The whole map first, then straight to the world', for: 'world', len: 9, keys: ({ p, g, a }, n) => { const s = stand(g, p, a.id!), h = home(p), az = close(s.az, 0); return [{ t: 0, pose: h, on: null, e: 'soft' }, { t: n * 0.62, pose: { ...s, az }, on: a.id, e: 'flow' }, { t: n, pose: { ...s, az: az + 0.32, d: s.d * 0.94 }, on: a.id }] } },
  { k: 'find', label: 'Point it out', tip: 'The map, then the neighbourhood of the world', for: 'world', len: 6, keys: ({ p, g, a }, n) => { const w = world(g, a.id!), h = home(p); return [{ t: 0, pose: h, on: null, e: 'soft' }, { t: n, pose: { ...h, x: w.x, z: w.z, d: 62 * back(p) }, on: a.id }] } },
  ofMap('drift', 'Drift over the galaxy', 'The whole map, hardly moving', 8, (s) => [{ ...s, az: -0.16 }, { ...s, az: 0.16, d: s.d * 0.93 }, 'linear']),
  ofMap('lift', 'Lift off', 'From inside the disc up to the whole map', 7, (s) => [{ ...s, x: 40, z: 60, d: 46, pol: 1.44, az: 0.5 }, s]),
  ofMap('spin', 'Spin', 'Straight down on the disc, turning', 10, (s) => [{ ...s, pol: 0.02, d: s.d * 0.95, az: -0.5 }, { ...s, pol: 0.02, d: s.d * 0.95, az: 0.5 }, 'linear']),
  ofMap('heart', 'Round the Core', 'Close to the bright middle', 9, (s, r) => [{ ...s, x: r.g.core[0], z: r.g.core[1], d: 74, pol: 1.16, az: -0.7 }, { ...s, x: r.g.core[0], z: r.g.core[1], d: 66, pol: 1.2, az: 0.5 }, 'linear']),
  { k: 'ride', label: 'Ride the route', tip: 'Along the lane from its first stop to its last', for: 'route', len: 12, keys: ({ p, g, a }, n) => { const r = g.lanes.routes.find((x) => x.n === a.route)!, at = (i: number, j: number): Pose => { const [x, z, u, v] = [r.pts[i], r.pts[i + 1], r.pts[j], r.pts[j + 1]]; return { x, y: 0, z, az: Math.atan2(x - u, z - v), pol: 1.12, d: 8 * back(p), roll: 0, fov: 46 } }, m = r.pts.length; const s = at(0, Math.min(12, m - 2)), e = at(m - 2, Math.max(0, m - 14)); return [{ t: 0, pose: s, on: null, e: 'soft' }, { t: n, pose: { ...e, az: close(e.az + Math.PI, s.az) }, on: null, via: { k: 'route', n: a.route, chase: 1 } }] } },
  { k: 'route', label: 'The whole route', tip: 'High enough to see it from end to end', for: 'route', len: 6, keys: ({ p, g, a }, n) => { const s = over(p, g.lanes.routes.find((x) => x.n === a.route)!.pts); return [{ t: 0, pose: { ...s, d: s.d * 1.14, az: -0.08 }, on: null, e: 'soft' }, { t: n, pose: { ...s, az: 0.06 }, on: null }] } },
  { k: 'region', label: 'Over the region', tip: 'Down from the whole map to one region', for: 'region', len: 7, keys: ({ p, g, a }, n) => { const s = over(p, ringOf(g, a.region)); return [{ t: 0, pose: home(p), on: null, e: 'soft' }, { t: n, pose: { ...s, az: 0.1, pol: 0.68 }, on: null }] } },
]
/** The border of a region, or where its worlds lie if it has none. */
export const ringOf = (g: Ground, region: string) => g.regions.find((r) => r.name === region)?.ring ?? g.planets.filter((p) => p.region === region).flatMap((p) => [p.x, p.z])

export const JOINS = { cut: 'Cut', move: 'Fly there', jump: 'Hyperspace', dip: 'Fade', whip: 'Whip', flash: 'Flash' } as const
export type Join = keyof typeof JOINS
const TAKES: Record<Join, number> = { cut: 0, move: 3, jump: 3.6, dip: 0, whip: 0, flash: 0 }

/** Put a shot in at `t`: whatever the camera did there from then on, for as long as the shot lasts, makes way. */
export function addShot(p: Project, g: Ground, a: About, s: Shot, join: Join, t: number, len: number): Project {
  const first = p.cam.length === 1 && t <= p.cam[0].t + 1e-3, lead = first ? 0 : TAKES[join], keys = s.keys({ p, g, a }, len).map((k) => ({ ...k, t: k.t + t + lead })), end = keys[keys.length - 1].t
  const via: Via = join === 'dip' || join === 'flash' || join === 'whip' ? { k: join, d: join === 'dip' ? 1 : 0.5 } : { k: join }
  let was = p.cam.filter((k) => k.t < t - 1e-3)
  if (!first && (was.length || p.cam.length)) {
    const now = takeAt(p, t, g), turn = close(keys[0].pose.az, now.pose.az) - keys[0].pose.az
    // The camera has to be somewhere when it leaves: where it is now.
    if (lead) was = [...was, { t, pose: { ...now.pose }, on: now.on, e: 'soft' }]
    for (const k of keys) k.pose = { ...k.pose, az: k.pose.az + turn }
    keys[0] = { ...keys[0], via }
  }
  return { ...p, cam: [...(first ? [] : was), ...keys, ...p.cam.filter((k) => k.t > end + 1e-3)], dur: Math.max(p.dur, end) }
}

// -- looks ------------------------------------------------------------------------------------

export type Look = { k: string; label: string; scene: Record<string, number>; style?: Partial<Style>; swatch: [string, string, string] }
/** What a look may touch; the rest of the project stays as it is. */
const TOUCH = SCENE.filter((s) => s.g === 'Light' || s.g === 'Lens' || s.g === 'Hologram').map((s) => s.k)
export const LOOKS: Look[] = [
  { k: 'plain', label: 'As the map', scene: {}, swatch: ['#0b1020', '#5a6fa8', '#ffe2a0'] },
  { k: 'cinema', label: 'Cinema', scene: { contrast: 0.3, split: 0.55, sat: 1.05, streak: 0.55, bloom: 0.55, vignette: 1.3, grain: 1.6 }, style: { shadow: '#123a5c', light: '#ffb878' }, swatch: ['#0a1c2c', '#2f6f8f', '#ffb878'] },
  { k: 'desert', label: 'Twin suns', scene: { temp: 0.45, sat: 1.12, split: 0.4, bloom: 0.7, exposure: 0.15, fade: 0.12 }, style: { shadow: '#5a2a3a', light: '#ffc36b' }, swatch: ['#3a1a20', '#d9823f', '#ffe0a0'] },
  { k: 'rim', label: 'Cold rim', scene: { temp: -0.5, sat: 0.72, contrast: 0.3, bloom: 0.5, vignette: 1.5, streak: 0.35 }, swatch: ['#060d18', '#4f7fa8', '#dff2ff'] },
  { k: 'dream', label: 'Soft glow', scene: { bloom: 1.1, contrast: -0.12, sat: 1.1, fade: 0.25, dof: 0.35, streak: 0.2 }, swatch: ['#1c1836', '#a88ae0', '#ffe6f2'] },
  { k: 'mini', label: 'Miniature', scene: { dof: 0.95, sat: 1.3, contrast: 0.2, exposure: 0.2 }, swatch: ['#14202c', '#58c08a', '#ffd86b'] },
  { k: 'noir', label: 'Black and white', scene: { sat: 0, contrast: 0.55, grain: 2.6, vignette: 1.6 }, swatch: ['#0a0a0a', '#6e6e6e', '#f4f4f4'] },
  { k: 'film77', label: 'Old print', scene: { sat: 0.82, fade: 0.5, temp: 0.18, grain: 4, aberr: 2.4, contrast: 0.12, bloom: 0.55 }, swatch: ['#231d1a', '#8a7358', '#f0dfba'] },
  { k: 'holo', label: 'Hologram', scene: { holo: 1, lines: 0.65, glitch: 0.12, bloom: 0.8, vignette: 0.7 }, style: { holo: '#5fc8ff' }, swatch: ['#04141f', '#2f9fd8', '#c8f2ff'] },
  { k: 'sith', label: 'Red hologram', scene: { holo: 1, lines: 0.65, glitch: 0.2, bloom: 0.9, vignette: 1 }, style: { holo: '#ff4a3a' }, swatch: ['#1c0404', '#c4281c', '#ffc8b8'] },
  { k: 'amber', label: 'Amber terminal', scene: { holo: 1, lines: 0.9, glitch: 0, bloom: 0.6 }, style: { holo: '#ffae3a' }, swatch: ['#1a0f02', '#c27a14', '#ffe3a8'] },
  { k: 'signal', label: 'Bad signal', scene: { glitch: 0.75, aberr: 6, grain: 3.5, sat: 0.8, lines: 0.6, holo: 0.25, contrast: 0.2 }, style: { holo: '#7fd8ff' }, swatch: ['#101418', '#5f7f8a', '#ff5a4a'] },
]
export function wear(p: Project, l: Look): Project {
  const scene = Object.fromEntries(Object.entries(p.scene).filter(([k]) => !TOUCH.includes(k)))
  return { ...p, scene: { ...scene, ...l.scene }, style: { ...p.style, shadow: STYLE.shadow, light: STYLE.light, holo: STYLE.holo, ...l.style } }
}

/** How much of the map is drawn. */
export const AMOUNTS: { k: string; label: string; tip: string; scene: Record<string, number>; names: boolean }[] = [
  { k: 'all', label: 'Everything', tip: 'Names, lanes, borders and grid', scene: {}, names: true },
  { k: 'map', label: 'Map', tip: 'Lanes and borders, no names or grid', scene: { grid: 0, names: 0 }, names: false },
  { k: 'lanes', label: 'Lanes only', tip: 'Worlds and the lanes between them', scene: { grid: 0, names: 0, borders: 0, borderGlow: 0 }, names: false },
  { k: 'space', label: 'Only space', tip: 'Worlds, stars and gas: no lines at all', scene: { grid: 0, names: 0, borders: 0, borderGlow: 0, lanes: 0 }, names: false },
]
const LINES = ['grid', 'names', 'borders', 'borderGlow', 'lanes']
export function amount(p: Project, k: string): Project {
  const a = AMOUNTS.find((x) => x.k === k)!, scene = Object.fromEntries(Object.entries(p.scene).filter(([x]) => !LINES.includes(x)))
  return { ...p, scene: { ...scene, ...a.scene }, layers: p.layers.map((l) => (l.type === 'labels' || l.type === 'marks' ? { ...l, off: !a.names } : l)) }
}

// -- whole compositions --------------------------------------------------------------------------

export type Template = { k: string; label: string; tip: string; needs: ('world' | 'to' | 'route' | 'region')[]; make: (r: Room) => Pick<Project, 'name' | 'dur' | 'cam'> & Partial<Project> }
const move = (k: Layer['in']['k'], d: number) => ({ k, d })
/** Where things go in a wide frame and in a tall one. */
const lay = (p: Project) => { const tall = wide(p) < 1; return { tall, title: tall ? { x: 50, y: 15, align: 'center' } : { x: 7, y: 15, align: 'left' }, under: tall ? { x: 50, y: 21, align: 'center' } : { x: 7, y: 23.5, align: 'left' }, big: tall ? 104 : 116, card: tall ? { x: 50, y: 82, width: 860 } : { x: 83, y: 58, width: 470 }, foot: tall ? { x: 50, y: 86, align: 'center' } : { x: 50, y: 87, align: 'center' } } }
const say = (n: number) => n.toLocaleString('en-US')
const kindOf = (w: Planet) => `${shortName(w.region)}${w.distance ? `, ${say(w.distance)} light years from the Core` : ''}`

export const TEMPLATES: Template[] = [
  { k: 'profile', label: 'Planet profile', tip: 'The galaxy, the way down, then the world with its name and facts', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), q = lay(p), s = stand(g, p, w.id), az = close(s.az, 0), sx = q.tall ? 0 : -7
    return { name: w.name, dur: 14, cam: [{ t: 0, pose: home(p), on: null, e: 'soft' }, { t: 5, pose: { ...s, az }, on: w.id, e: 'linear' }, { t: 14, pose: { ...s, az: az + 0.62, d: s.d * 0.96 }, on: w.id }],
      scene: { sx: [{ t: 3.4, v: 0, e: 'soft' }, { t: 5.4, v: sx }], sy: q.tall ? [{ t: 3.4, v: 0, e: 'soft' }, { t: 5.4, v: -3 }] : [{ t: 3.4, v: 0, e: 'soft' }, { t: 5.4, v: 5 }], streak: 0.25, grid: [{ t: 2.5, v: 1, e: 'soft' }, { t: 4.5, v: 0 }] },
      layers: [layer('labels', 0, 4.2, { many: 0.42 }), layer('pin', 0.8, 3.6, { at: { id: w.id }, look: 'bracket', size: 40 }, { in: move('scale', 0.5) }), layer('hud', 0, 14, { alpha: 0.8 }, { in: move('draw', 1.4) }),
        layer('text', 5.3, 8.3, { text: w.name, size: q.big, caps: true, ...q.title }, { in: move('decode', 1.1) }), layer('text', 5.9, 7.7, { text: kindOf(w), font: 'Libre Franklin', weight: '500', size: 30, color: '#cfe9f0', ...q.under }, { in: move('rise', 0.7) }), layer('card', 6.6, 7, { at: { id: w.id }, look: 'screen', ...q.card }, { in: move('draw', 1) })] } } },
  { k: 'where', label: 'Where is it?', tip: 'Finds a world on the map and says how far out it lies', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), q = lay(p), h = home(p), core = { x: g.core[0], z: g.core[1] }, near = over(p, [w.x, w.z, core.x, core.z], 60), both = { ...near, d: near.d * 1.18 }, out = w.x < core.x ? -1 : 1
    return { name: `Where is ${w.name}?`, dur: 11, cam: [{ t: 0, pose: { ...h, az: -0.12 }, on: null, e: 'linear' }, { t: 3.2, pose: h, on: null, e: 'soft' }, { t: 6.4, pose: both, on: null, e: 'linear' }, { t: 11, pose: { ...both, az: 0.08 }, on: null }], scene: { galaxy: [{ t: 2.8, v: 1, e: 'soft' }, { t: 5, v: 0.45 }], names: 0.6, lanes: 0.6 },
      layers: [layer('region', 1.4, 9.6, { region: w.region, color: '#3f9cf5', hatch: 0.35 }, { in: move('draw', 1.2) }), layer('labels', 0, 11, { many: 0.3 }), layer('measure', 5.6, 5.4, { a: core, b: { id: w.id } }, { in: move('draw', 1.3) }), layer('pin', 3.4, 7.6, { at: { id: w.id }, look: 'line', dx: q.tall ? -18 * out : 9 * out, dy: q.tall ? 9 : -13, size: 54, sub: shortName(w.region) }, { in: move('draw', 0.9) }),
        layer('text', 0.3, 2.9, { text: `Where is ${w.name}?`, size: q.big * 0.9, ...q.foot, glow: 0.25 }, { in: move('rise', 0.8) })] } } },
  { k: 'journey', label: 'Journey', tip: 'From one world to another through hyperspace', needs: ['world', 'to'], make: ({ p, g, a }) => {
    const x = world(g, a.id!), y = world(g, a.to!), q = lay(p), s = stand(g, p, x.id), e = stand(g, p, y.id), az = close(e.az, s.az)
    return { name: `${x.name} to ${y.name}`, dur: 13, cam: [{ t: 0, pose: { ...s, az: s.az - 0.3 }, on: x.id, e: 'linear' }, { t: 4, pose: s, on: x.id }, { t: 8, pose: { ...e, az }, on: y.id, via: { k: 'jump' }, e: 'linear' }, { t: 13, pose: { ...e, az: az + 0.35 }, on: y.id }], scene: { streak: 0.3 },
      layers: [layer('text', 0.5, 3.3, { text: x.name, size: q.big, caps: true, ...q.title }, { in: move('decode', 0.9) }), layer('text', 0.9, 2.9, { text: kindOf(x), font: 'Libre Franklin', weight: '500', size: 30, color: '#cfe9f0', ...q.under }, { in: move('rise', 0.6) }), layer('text', 8.2, 4.6, { text: y.name, size: q.big, caps: true, ...q.title }, { in: move('decode', 0.9) }), layer('text', 8.6, 4.2, { text: kindOf(y), font: 'Libre Franklin', weight: '500', size: 30, color: '#cfe9f0', ...q.under }, { in: move('rise', 0.6) })] } } },
  { k: 'lane', label: 'Trade route', tip: 'Draws a route across the map, then rides along it', needs: ['route'], make: ({ p, g, a }) => {
    const r = g.lanes.routes.find((x) => x.n === a.route)!, q = lay(p), s = over(p, r.pts), ride = SHOTS.find((x) => x.k === 'ride')!.keys({ p, g, a }, 9)
    return { name: r.name, dur: 17, cam: [{ t: 0, pose: { ...s, d: s.d * 1.12 }, on: null, e: 'soft' }, { t: 5, pose: s, on: null, e: 'soft' }, { ...ride[0], t: 8, pose: { ...ride[0].pose, az: close(ride[0].pose.az, 0) } }, { ...ride[1], t: 17, pose: { ...ride[1].pose, az: close(ride[1].pose.az, close(ride[0].pose.az, 0)) } }], scene: { lanes: 0.55, names: 0.6 },
      layers: [layer('path', 0.6, 16.4, { of: 'route', route: r.n, draw: [{ t: 0, v: 0, e: 'soft' }, { t: 3.6, v: 1 }], width: [{ t: 5, v: 1.2, e: 'soft' }, { t: 7.4, v: 0.6 }] }), layer('text', 0.8, 4.6, { text: r.name, size: q.big, ...q.foot, glow: 0.2 }, { in: move('rise', 0.8) }), layer('hud', 7.4, 9.6, { look: 'corners', alpha: 0.8 }, { in: move('draw', 1) })] } } },
  { k: 'region', label: 'Region spotlight', tip: 'One region lit up, the rest set back', needs: ['region'], make: ({ p, g, a }) => {
    const q = lay(p), s = over(p, ringOf(g, a.region)), n = g.planets.filter((x) => x.region === a.region).length
    return { name: shortName(a.region), dur: 10, cam: [{ t: 0, pose: home(p), on: null, e: 'soft' }, { t: 4.6, pose: { ...s, pol: 0.66 }, on: null, e: 'linear' }, { t: 10, pose: { ...s, pol: 0.72, az: 0.14, d: s.d * 0.94 }, on: null }], scene: { others: [{ t: 1.2, v: 1, e: 'soft' }, { t: 2.8, v: 0.12 }], names: [{ t: 1.2, v: 1, e: 'soft' }, { t: 2.8, v: 0.3 }] }, style: { ...STYLE, spot: { regions: [a.region], ids: [] } },
      layers: [layer('region', 1.4, 8.6, { region: a.region, color: '#4bd5ee', fill: 0.16, hatch: 0.4 }, { in: move('draw', 1.6) }), layer('labels', 4.2, 5.8, { which: 'region', region: a.region, many: 0.6 }), layer('text', 3, 6.6, { text: shortName(a.region), size: q.big, ...q.title }, { in: move('decode', 1) }), layer('text', 3.5, 6.1, { text: `${n} worlds and stations on the map`, font: 'Libre Franklin', weight: '500', size: 30, color: '#cfe9f0', ...q.under }, { in: move('rise', 0.7) })] } } },
  { k: 'number', label: 'How far out', tip: 'The distance from the Core, counted up', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), s = stand(g, p, w.id, 0.62), q = lay(p)
    return { name: `${w.name}: distance`, dur: 7, cam: [{ t: 0, pose: { ...s, az: s.az - 0.3 }, on: w.id, e: 'linear' }, { t: 7, pose: { ...s, az: s.az + 0.25 }, on: w.id }], scene: { sx: q.tall ? 0 : 22, sy: q.tall ? 14 : 0, streak: 0.4, lanes: 0, ships: 0, others: 0 }, style: { ...STYLE, spot: { regions: [], ids: [w.id] } },
      layers: [layer('shape', 0, 7, { look: 'scrim', side: q.tall ? 'top' : 'left', w: 1200, h: 900, fill: 0.7, line: 0 }), layer('text', 0.4, 6.4, { text: w.name, size: 54, color: '#d9c48a', ...(q.tall ? { x: 50, y: 14, align: 'center' } : { x: 7, y: 38, align: 'left' }) }, { in: move('rise', 0.6) }), layer('number', 0.8, 6, { to: w.distance ?? 0, count: 2.4, size: q.tall ? 170 : 190, note: 'light years from the Core', ...(q.tall ? { x: 50, y: 23, align: 'center' } : { x: 7, y: 52, align: 'left' }) }, { in: move('fade', 0.4) })] } } },
  { k: 'versus', label: 'Two worlds', tip: 'One world, a whip of the camera, the other', needs: ['world', 'to'], make: ({ p, g, a }) => {
    const x = world(g, a.id!), y = world(g, a.to!), q = lay(p), s = stand(g, p, x.id, 0.55), e = stand(g, p, y.id, 0.55), card = { look: 'lower', facts: ['type', 'region', 'distance'], ...(q.tall ? { x: 50, y: 82, width: 900 } : { x: 30, y: 80, width: 900 }) }
    return { name: `${x.name} and ${y.name}`, dur: 10, cam: [{ t: 0, pose: { ...s, az: s.az - 0.2 }, on: x.id, e: 'linear' }, { t: 5, pose: { ...s, az: s.az + 0.15 }, on: x.id }, { t: 5, pose: { ...e, az: e.az - 0.2 }, on: y.id, via: { k: 'whip', d: 0.5 }, e: 'linear' }, { t: 10, pose: { ...e, az: e.az + 0.15 }, on: y.id }], scene: { streak: 0.3 },
      layers: [layer('card', 0.5, 4.2, { at: { id: x.id }, ...card }, { in: move('left', 0.7), out: move('left', 0.3) }), layer('card', 5.4, 4.6, { at: { id: y.id }, ...card }, { in: move('left', 0.7) })] } } },
  { k: 'brief', label: 'Hologram briefing', tip: 'The map as a projection, with a target picked out', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), h = home(p), q = lay(p)
    return { name: `Briefing: ${w.name}`, dur: 12, cam: [{ t: 0, pose: { ...h, az: -0.35, pol: 0.9 }, on: null, e: 'soft' }, { t: 7, pose: { ...h, x: w.x, z: w.z, d: 40 * back(p), az: 0.2, pol: 0.95 }, on: null, e: 'linear' }, { t: 12, pose: { ...h, x: w.x, z: w.z, d: 36 * back(p), az: 0.38, pol: 0.95 }, on: null }], scene: { holo: 1, glitch: [{ t: 0, v: 0.6, e: 'out' }, { t: 1.2, v: 0.08 }], lines: 0.7, bloom: 0.8, gas: 0, stars: 0.5 },
      layers: [layer('hud', 0, 12, { look: 'target', color: '#8fe0ff', accent: '#ff5a48', alpha: 0.75 }, { in: move('flicker', 0.8) }), layer('labels', 1, 5, { many: 0.35, color: '#bfeaff', big: '#ffffff' }), layer('pin', 5.4, 6.6, { at: { id: w.id }, look: 'bracket', accent: '#ff5a48', color: '#ffffff', size: 56 }, { in: move('scale', 0.6) }), layer('card', 7, 5, { at: { id: w.id }, look: 'bare', color: '#d8f4ff', ...q.card }, { in: move('type', 1.2) })] } } },
  { k: 'crawl', label: 'Opening crawl', tip: 'Text into the distance, then down to a world', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), s = stand(g, p, w.id, 0.5), end = { ...s, pol: 1.32 }, eye = eyeOf(end), tilt = end.pol + 0.95
    // From the same place, looking up at nothing but stars: then the camera only has to tilt down.
    const up = { ...end, pol: tilt, x: eye[0] - end.d * Math.sin(tilt) * Math.sin(end.az), y: eye[1] - end.d * Math.cos(tilt), z: eye[2] - end.d * Math.sin(tilt) * Math.cos(end.az) }
    return { name: `${w.name}: opening`, dur: 34, cam: [{ t: 0, pose: up, on: w.id }, { t: 26, pose: up, on: w.id, e: 'soft' }, { t: 31, pose: end, on: w.id, e: 'linear' }, { t: 34, pose: { ...end, az: end.az + 0.08 }, on: w.id }], scene: { lanes: 0, borders: 0, borderGlow: 0, ships: 0, others: 0 }, style: { ...STYLE, spot: { regions: [], ids: [w.id] } },
      layers: [layer('crawl', 0.5, 27, { title: `Episode\n${w.name.toUpperCase()}` })] } } },
  { k: 'loop', label: 'Endless loop', tip: 'One full, even turn: starts where it ends. No text', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), s = stand(g, p, w.id)
    return { name: `${w.name}: loop`, dur: 16, cam: [{ t: 0, pose: s, on: w.id, e: 'linear' }, { t: 16, pose: { ...s, az: s.az + Math.PI * 2 }, on: w.id }], scene: { lanes: 0, borders: 0, borderGlow: 0, ships: 0, grid: 0, names: 0 }, style: { ...STYLE, rate: 0 } } } },
  { k: 'cutout', label: 'World without background', tip: 'See-through behind it, to lay over your own footage', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), s = stand(g, p, w.id, 0.6)
    return { name: `${w.name}: cut-out`, dur: 8, cam: [{ t: 0, pose: { ...s, az: s.az - 0.25 }, on: w.id, e: 'linear' }, { t: 8, pose: { ...s, az: s.az + 0.25 }, on: w.id }], scene: { lanes: 0, borders: 0, borderGlow: 0, ships: 0, others: 0, moons: 0, suns: 0, nebulae: 0, stars: 0, galaxy: 0, far: 0, grid: 0, names: 0 }, style: { ...STYLE, back: 'clear', rate: 4, spot: { regions: [], ids: [w.id] } } } } },
  { k: 'overlay', label: 'Text over your footage', tip: 'Only a name and facts, see-through behind', needs: ['world'], make: ({ p, g, a }) => {
    const w = world(g, a.id!), q = lay(p)
    return { name: `${w.name}: lower third`, dur: 7, cam: [{ t: 0, pose: home(p), on: null }], scene: { worlds: 0, nebulae: 0, lanes: 0, borders: 0, borderGlow: 0, ships: 0, stars: 0, galaxy: 0, far: 0, grid: 0, names: 0 }, style: { ...STYLE, back: 'clear' }, layers: [layer('card', 0.3, 6.2, { at: { id: w.id }, look: 'lower', facts: ['region', 'distance', 'climate'], ...(q.tall ? { x: 50, y: 80, width: 920 } : { x: 31, y: 82, width: 960 }) }, { in: move('left', 0.8), out: move('left', 0.4) })] } } },
  { k: 'empty', label: 'Empty project', tip: 'The whole map and nothing else', needs: [], make: ({ p }) => ({ name: 'Untitled', dur: 10, cam: [{ t: 0, pose: home(p), on: null }] }) },
]
/** The worlds a project speaks of. First the one the camera ends at. */
export const cast = (p: Project): number[] => [...new Set([...p.cam.map((k) => k.on).reverse(), ...p.layers.flatMap((l) => fieldsOf(l.type).flatMap((f) => (f.kind === 'world' ? [(l.p[f.k] as { id?: number } | null | undefined)?.id] : f.kind === 'worlds' ? ((l.p[f.k] as number[] | undefined) ?? []) : [])))].filter((x) => typeof x === 'number'))]
/**
 * The same film about another world: camera, layers and words go over to it, the rest stays.
 * Beside the world, the camera stands to its sun and its size as it stood to the old one's.
 */
export function swap(p: Project, g: Ground, from: number, to: number): Project {
  const a = world(g, from), b = world(g, to), s = stand(g, p, from), q = stand(g, p, to), k = q.d / s.d, turn = q.az - s.az, c = Math.cos(turn), n = Math.sin(turn)
  let was: { near: boolean; az: number; out: number } | null = null
  const cam = p.cam.map((key): CamKey => {
    const v = key.pose, dx = v.x - a.x, dz = v.z - a.z, near = key.on === from && v.d < s.d * 10, there = key.on === from || Math.hypot(dx, dz) < 0.5
    // It turns as far as it did, but between the map and the world it takes the short way round.
    const az = v.az + (near ? turn : 0), out: number = !was ? az : was.near === near ? was.out + v.az - was.az : close(az, was.out)
    was = { near, az: v.az, out }
    return { ...key, on: key.on === from ? to : key.on, pose: near ? { ...v, x: b.x + (dx * c + dz * n) * k, y: v.y * k, z: b.z + (dz * c - dx * n) * k, d: v.d * k, az: out } : { ...v, ...(there ? { x: b.x + dx, z: b.z + dz } : {}), az: out } }
  })
  const [r1, r2] = [shortName(a.region), shortName(b.region)], words = new Map<string, string>()
  // What is said of the other worlds in it stays. "Core" and "Colonies" alone can mean anything, so inside a sentence only names like "Outer Rim" change.
  for (const x of cast(p)) if (x !== from) { const w = g.planets.find((o) => o.id === x); if (w) words.set(kindOf(w), kindOf(w)).set(w.name, w.name) }
  if (r1.includes(' ')) words.set(r1, r2)
  words.set(kindOf(a), kindOf(b)).set(a.name.toUpperCase(), b.name.toUpperCase()).set(a.name, b.name)
  const find = new RegExp(`(?<!\\p{L})(?:${[...words.keys()].sort((x, y) => y.length - x.length).map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})(?!\\p{L})`, 'gu'), tell = (t: string) => (t === r1 ? r2 : t.replace(find, (w) => words.get(w)!))
  const id = (x: number) => (x === from ? to : x), region = (r: string) => (r === a.region ? b.region : r)
  const layers = p.layers.map((l): Layer => {
    const f = { ...l.p }
    for (const { k: x, kind } of fieldsOf(l.type)) {
      const v = f[x]
      if (kind === 'world' && (v as { id?: number } | null)?.id === from) f[x] = { id: to }
      else if (kind === 'worlds' && Array.isArray(v)) f[x] = v.map(id)
      else if (kind === 'region' && typeof v === 'string') f[x] = region(v)
      else if ((kind === 'text' || kind === 'long') && typeof v === 'string') f[x] = tell(v)
    }
    // Its distance, counted up. Where nobody knows the distance there is nothing to count.
    const far = l.type === 'number' && !!a.distance && f.to === a.distance
    return { ...l, name: tell(l.name), p: far ? { ...f, to: b.distance ?? 0 } : f, ...(far && !b.distance ? { off: true } : {}) }
  })
  const name = tell(p.name)
  return { ...p, id: uid(), name: name.includes(b.name) ? name : `${name} ${b.name}`, cam, layers, style: { ...p.style, spot: { regions: p.style.spot.regions.map(region), ids: p.style.spot.ids.map(id) } } }
}

/** A new project from a template, in the frame, rate and size of the one that is open. */
export function start(t: Template, p: Project, g: Ground, a: About): Project { return { ...blank(), w: p.w, h: p.h, fps: p.fps, ...t.make({ p, g, a }) } }
