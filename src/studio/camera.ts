/**
 * Where the camera is at any moment of a project, and what the lens does there.
 *
 * Everything is worked out from the keys and the time alone, so any frame can be asked for in
 * any order. The moves are the map's own (galaxy/scene.ts): zooms take equal time a step, a
 * jump turns to its heading before the stars stretch, a ride banks into the bends.
 */
import type { Lanes, Planet } from '../types.ts'
import { course } from './course.ts'
import { extras } from './extras.ts'
import { ease, flow, scene, SCENE, type CamKey, type Pose, type Project, type Style } from './model.ts'

export type V3 = [number, number, number]
/** One frame of the picture, in full. */
export type Take = {
  /** Project time, and the clock of the world in it: both in seconds. */
  t: number; clock: number
  eye: V3; at: V3; roll: number; fov: number
  /** The same view as a pose, for instruments and for taking hold of it. */
  pose: Pose
  /** Shift of the picture, share of its width and height. */
  shift: [number, number]
  /** The world the camera is beside, and one it is leaving. */
  on: number | null; from: number | null
  streak: number; tunnel: number; flash: number; rush: number; leap: number
  /** The scene's numbers at this moment, by name. */
  s: Record<string, number>
  style: Style
}

const RAD = Math.PI / 180
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const step = (v: number, a: number, b: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k) }
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
export const eyeOf = (p: Pose): V3 => { const s = Math.sin(p.pol) * p.d; return [p.x + s * Math.sin(p.az), p.y + Math.cos(p.pol) * p.d, p.z + s * Math.cos(p.az)] }
/** The pose that sees from `eye` to `at`; its bearing is the turn nearest to `near`, so a camera never unwinds. */
export function poseOf(eye: V3, at: V3, roll: number, fov: number, near = 0): Pose {
  const x = eye[0] - at[0], y = eye[1] - at[1], z = eye[2] - at[2], d = Math.hypot(x, y, z) || 1e-6, az = Math.atan2(x, z)
  return { x: at[0], y: at[1], z: at[2], az: near + turn(az - near), pol: Math.acos(clamp(y / d, -1, 1)), d, roll, fov }
}
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
const mix = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]

// -- lines to ride along ------------------------------------------------------------------

/** A line on the map with its corners taken off: a camera feels bends the eye forgives. */
export type Track = { pts: Float64Array; n: number; step: number }
const STEP = 0.4
export function track(flat: number[], soft = 7): Track {
  const run = [0]
  for (let i = 2; i < flat.length; i += 2) run.push(run[run.length - 1] + Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]))
  const len = run[run.length - 1], n = Math.max(2, Math.ceil(len / STEP) + 1), raw = new Float64Array(n * 2), out = new Float64Array(n * 2)
  for (let i = 0, k = 0; i < n; i++) {
    const s = (len * i) / (n - 1)
    while (k < run.length - 2 && run[k + 1] < s) k++
    const f = clamp((s - run[k]) / (run[k + 1] - run[k] || 1))
    raw[i * 2] = lerp(flat[k * 2], flat[k * 2 + 2] ?? flat[k * 2], f); raw[i * 2 + 1] = lerp(flat[k * 2 + 1], flat[k * 2 + 3] ?? flat[k * 2 + 1], f)
  }
  for (let i = 0; i < n; i++) {
    // Fewer neighbours towards the ends, so the line still starts and stops where it did.
    const m = Math.min(soft, i, n - 1 - i); let x = 0, z = 0, w = 0
    for (let j = -m; j <= m; j++) { const g = m + 1 - Math.abs(j); x += raw[(i + j) * 2] * g; z += raw[(i + j) * 2 + 1] * g; w += g }
    out[i * 2] = x / w; out[i * 2 + 1] = z / w
  }
  return { pts: out, n, step: len / (n - 1) || 1 }
}
const on = (tr: Track, u: number): [number, number] => { const f = clamp(u, 0, tr.n - 1), i = Math.min(tr.n - 2, Math.floor(f)), k = f - i, p = tr.pts; return [lerp(p[i * 2], p[i * 2 + 2], k), lerp(p[i * 2 + 1], p[i * 2 + 3], k)] }
const nearest = (tr: Track, x: number, z: number) => { let b = Infinity, at = 0; for (let i = 0; i < tr.n; i++) { const d = (tr.pts[i * 2] - x) ** 2 + (tr.pts[i * 2 + 1] - z) ** 2; if (d < b) { b = d; at = i } } return at }

/** The map, as the camera needs it. */
export type Roads = { lanes: Lanes; planets: Planet[] }
const tracks = new WeakMap<Lanes, Map<string, Track | null>>()
/** The line a camera rides to key `b`: a named route's, or the lanes between the two worlds. */
function roadTo(m: Roads, a: CamKey, b: CamKey): Track | null {
  const v = b.via
  if (v?.k !== 'route' && v?.k !== 'lanes') return null
  let all = tracks.get(m.lanes)
  if (!all) tracks.set(m.lanes, (all = new Map()))
  const key = v.k === 'route' ? `r${v.n}` : `${a.on}-${b.on}`
  let tr = all.get(key)
  if (tr === undefined) {
    const pts = v.k === 'route' ? m.lanes.routes.find((x) => x.n === v.n)?.pts ?? [] : a.on != null && b.on != null ? course(m.lanes, m.planets, [a.on, b.on]) : []
    all.set(key, (tr = pts.length >= 4 ? track(pts) : null))
  }
  return tr
}

// -- shake --------------------------------------------------------------------------------

const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
/** Smooth noise, -1..1. */
const drift = (t: number, k: number) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return lerp(hash(i + k * 57.3), hash(i + 1 + k * 57.3), u) * 2 - 1 }
const hand = (t: number, k: number) => drift(t, k) * 0.62 + drift(t * 2.7, k + 11) * 0.28 + drift(t * 6.1, k + 23) * 0.1

// -- from key to key -------------------------------------------------------------------------

const RIDES = ['move', 'route', 'lanes'], joined = (k: CamKey | undefined) => !!k && (!k.via || RIDES.includes(k.via.k))
function move(keys: CamKey[], i: number, t: number): Pose {
  const a = keys[i], b = keys[i + 1], p = a.pose, q = b.pose, k = (t - a.t) / (b.t - a.t)
  let g: (f: (x: Pose) => number) => number
  if (a.e === 'flow') {
    const before = i > 0 && joined(a) ? keys[i - 1] : null, after = joined(keys[i + 2]) ? keys[i + 2] : null
    g = (f) => flow(before && f(before.pose), f(p), f(q), after && f(after.pose), before && before.t, a.t, b.t, after && after.t, t)
  } else { const e = ease(a.e, k); g = (f) => lerp(f(p), f(q), e) }
  const d = Math.exp(g((x) => Math.log(x.d))), far = Math.abs(Math.log(p.d / q.d)) > 0.35
  // While zooming, what the camera looks at has to close in as fast as the camera does, or it leaves the frame.
  const w = clamp((p.d - d) / (p.d - q.d || 1)), place = (f: (x: Pose) => number) => (far ? lerp(f(p), f(q), w) : g(f))
  return { x: place((x) => x.x), y: place((x) => x.y), z: place((x) => x.z), az: g((x) => x.az), pol: g((x) => x.pol), d, roll: g((x) => x.roll), fov: g((x) => x.fov) }
}

function ride(a: CamKey, b: CamKey, tr: Track, chase: number, t: number): Pose {
  const k = (t - a.t) / (b.t - a.t), e = ease(a.e, k), p = a.pose, q = b.pose, ua = nearest(tr, p.x, p.z), ub = nearest(tr, q.x, q.z), u = lerp(ua, ub, e), dir = Math.sign(ub - ua) || 1
  const [x, z] = on(tr, u), [ax, az] = on(tr, ua), [bx, bz] = on(tr, ub), [fx, fz] = on(tr, u + dir * 6), [gx, gz] = on(tr, u - dir * 6), [hx, hz] = on(tr, u + dir * 16)
  const w = chase * step(k, 0, 0.22) * (1 - step(k, 0.78, 1)), base = lerp(p.az, q.az, e), behind = Math.atan2(gx - fx, gz - fz)
  const bend = turn(Math.atan2(fx - hx, fz - hz) - behind)
  return {
    x: x + lerp(p.x - ax, q.x - bx, e), y: lerp(p.y, q.y, e), z: z + lerp(p.z - az, q.z - bz, e),
    az: base + turn(behind - base) * w, pol: lerp(lerp(p.pol, q.pol, e), 1.16, w * 0.85), d: Math.exp(lerp(Math.log(p.d), Math.log(q.d), e)) * (1 + 0.35 * Math.sin(Math.PI * k)),
    roll: lerp(p.roll, q.roll, e) + clamp(bend * 60, -16, 16) * w, fov: lerp(p.fov, q.fov, e) + 12 * Math.sin(Math.PI * k) * w,
  }
}

/** How a jump's time is shared out: turning and running up, inside, and coming to rest. */
const LEAVE = 0.24, ARRIVE = 0.66
const drop = (k: number) => (k >= 1 ? 1 : 1 - 2 ** (-9 * k))
const streaks = (k: number, ms: number) => (k < LEAVE ? (k / LEAVE) ** 1.8 : k < ARRIVE ? 1 : Math.max(0, 1 - ((k - ARRIVE) * ms) / 560) ** 1.6)
type Lens = { streak: number; tunnel: number; flash: number; rush: number; leap: number }
function jump(a: CamKey, b: CamKey, t: number): { eye: V3; at: V3; roll: number; fov: number; lens: Lens } {
  const len = b.t - a.t, k = (t - a.t) / len, ms = len * 1000, p = a.pose, q = b.pose, eye = eyeOf(p), look = unit([p.x - eye[0], p.y - eye[1], p.z - eye[2]])
  const head = unit([q.x - eye[0], 0, q.z - eye[2]]), streak = streaks(k, ms)
  let leap = 0
  for (let i = 0; i < 24; i++) leap += (0.3 + 3.4 * streaks((k * (i + 0.5)) / 24, ms)) * ((k * len) / 24)
  if (k < LEAVE) {
    const x = k / LEAVE, run = x ** 3.4, dir = unit(mix(look, head, step(x, 0, 0.8)))
    // Pass beside the world being left, not through it.
    let side: V3 = [-head[2], 0, head[0]]
    if ((p.x - eye[0]) * side[0] + (p.z - eye[2]) * side[2] > 0) side = [-side[0], 0, -side[2]]
    const pos = add(add(eye, side, 1.1 * step(x, 0, 1) * Math.min(1, p.d / 2)), head, run * 7)
    return { eye: pos, at: add(pos, dir, p.d), roll: p.roll * (1 - x), fov: p.fov + (86 - p.fov) * run, lens: { streak, tunnel: 0, flash: 0.7 * step(x, 0.86, 1), rush: x * x, leap } }
  }
  const x = clamp((k - ARRIVE) / (1 - ARRIVE)), e = drop(x), since = Math.max(0, k - ARRIVE) * ms, on = (k - LEAVE) * ms
  const s: Pose = { ...q, az: q.az - 0.55 * (1 - e), pol: clamp(q.pol + 0.1 * (1 - e), 0.02, 3.1), d: q.d * Math.exp(4.1 * (1 - e)) }, end = eyeOf(s)
  const lens = k < ARRIVE ? { streak: 1, tunnel: step(on, 0, 520), flash: Math.max(0.7 * (1 - on / 420), 0.6 * step(k, ARRIVE - 0.05, ARRIVE)), rush: 0, leap }
    : { streak, tunnel: 1 - step(since, 0, 170), flash: 0.6 * Math.max(0, 1 - since / 300) ** 1.5, rush: 1 - e, leap }
  return { eye: end, at: [q.x, q.y, q.z], roll: q.roll * e, fov: q.fov + 40 * (1 - e), lens }
}

const still: Lens = { streak: 0, tunnel: 0, flash: 0, rush: 0, leap: 0 }

/** The whole description of the frame at `t`. */
export function takeAt(p: Project, t: number, m: Roads): Take {
  let k = keyed(p, t, m)
  for (const x of extras.values()) {
    const v = x.camera?.(k, p)
    if (!v) continue
    const roll = v.roll ?? v.pose?.roll ?? k.roll, fov = v.fov ?? v.pose?.fov ?? k.fov, eye = v.eye ?? (v.pose ? eyeOf(v.pose) : k.eye), at: V3 = v.at ?? (v.pose ? [v.pose.x, v.pose.y, v.pose.z] : k.at)
    k = { ...k, ...v, eye, at, roll, fov, pose: v.pose ? { ...v.pose, roll, fov } : v.eye || v.at ? poseOf(eye, at, roll, fov, k.pose.az) : { ...k.pose, roll, fov }, s: { ...k.s, ...v.s } }
  }
  return k
}
function keyed(p: Project, t: number, m: Roads): Take {
  const keys = p.cam, n = keys.length, s: Record<string, number> = {}
  for (const x of SCENE) s[x.k] = scene(p, x.k, t)
  let i = n - 1
  while (i > 0 && keys[i].t > t + 1e-9) i--
  const a = keys[i], b = keys[i + 1], inside = b && t > a.t && b.t - a.t > 1e-6, via = inside ? b.via?.k ?? 'move' : 'none'
  let pose: Pose, eye: V3 | null = null, at: V3 | null = null, roll = 0, fov = 0, lens = { ...still }, beside: number | null = a.on ?? null, from: number | null = null
  if (via === 'jump') {
    const j = jump(a, b, t); eye = j.eye; at = j.at; roll = j.roll; fov = j.fov; lens = j.lens
    if ((t - a.t) / (b.t - a.t) >= LEAVE) beside = b.on ?? null
    pose = poseOf(eye, at, roll, fov, a.pose.az)
  } else {
    const line = inside ? roadTo(m, a, b) : null
    pose = line && b.via && 'chase' in b.via ? ride(a, b, line, b.via.chase, t) : RIDES.includes(via) ? move(keys, i, t) : { ...a.pose }
    if (RIDES.includes(via)) {
      const x = a.on ?? null, y = b.on ?? null
      if (x !== null && y !== null && x !== y) { const late = t - a.t > (b.t - a.t) / 2; beside = late ? y : x; from = late ? x : y } else beside = y ?? x
    }
  }
  // Cuts that hide in something: it peaks on the cut itself.
  let cover = 0
  for (const k of [keys[i], keys[i + 1]]) {
    if (!k?.via || !('d' in k.via) || k.via.d <= 0) continue
    const x = (t - k.t) / (k.via.d / 2), near = 1 - Math.abs(x)
    if (near <= 0) continue
    if (k.via.k === 'dip') cover = Math.max(cover, near * near * (3 - 2 * near))
    else if (k.via.k === 'flash') lens.flash = Math.max(lens.flash, near * near)
    else { const w = near ** 3; pose = { ...pose, az: pose.az + (x < 0 ? -1.1 : 1.1) * w }; lens.rush = Math.max(lens.rush, near) }
  }
  s.cover = Math.max(s.cover, cover)
  if (!eye || !at) { pose.az += p.style.drift * RAD * t; eye = eyeOf(pose); at = [pose.x, pose.y, pose.z]; roll = pose.roll; fov = pose.fov }
  const sh = s.shake, ct = t * p.style.shakeRate * 0.9
  if (sh > 0) roll += hand(ct, 3) * 0.7 * sh
  lens.rush = Math.max(lens.rush, s.edge)
  return { t, clock: p.style.epoch + t * p.style.rate, eye, at, roll, fov, pose: { ...pose, roll, fov }, shift: [s.sx / 100 + (sh > 0 ? hand(ct, 1) * 0.011 * sh : 0), s.sy / 100 + (sh > 0 ? hand(ct, 2) * 0.013 * sh : 0)], on: beside, from, ...lens, s, style: p.style }
}

/** Does the camera jump from one place to another between two moments? What eases has to arrive at once then. */
export function cutBetween(p: Project, a: number, b: number) {
  for (const x of extras.values()) if (x.cuts?.some((t) => t > a + 1e-9 && t <= b + 1e-9)) return true
  return p.cam.some((k) => k.t > a + 1e-9 && k.t <= b + 1e-9 && !joined(k) && k.via?.k !== 'jump')
}
/** The nearest key within reach of `t`, if there is one. */
export const keyAt = (p: Project, t: number, within = 0.02) => p.cam.find((k) => Math.abs(k.t - t) <= within)

