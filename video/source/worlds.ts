// All of the map's places as one body of planets the film can move: thinned out, gathered into a number, let go again.
import * as THREE from 'three'
import { g, planets, clamp, lerp, at, soft, both, rnd, world } from './rig.ts'
const a: THREE.InstancedBufferAttribute = g.batch.at.iPos, home = (a.array as Float32Array).slice(), n = a.count
const idOf: number[] = []; for (const [id, i] of g.slot as Map<number, number>) idOf[i] = id
const byId = new Map(planets.map((p: any) => [p.id, p])), rec = idOf.map((id) => byId.get(id) as any)
/** The 1,415 that are worlds; nebulae, clusters and stations stay where they are. */
export const real = rec.map((p, i) => (p && (!p.kind || p.kind === 'world') ? i : -1)).filter((i) => i >= 0)

/** Exactly as many points as there are worlds, spread evenly inside the figures (Lloyd's method). */
function figures(text: string, count: number) {
  const w = 900, h = 330, c = new OffscreenCanvas(w, h), x = c.getContext('2d')!; x.font = '800 380px SG'; let u = 0; const run = (draw: boolean, o = 0) => { u = o; for (const ch of text) { if (draw) x.fillText(ch, u - (ch === ',' ? 26 : 0), 300); u += x.measureText(ch).width - (ch === ',' ? 62 : -6) } return u }; run(true, (w - run(false)) / 2)
  const d = x.getImageData(0, 0, w, h).data, px: number[] = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (d[(j * w + i) * 4 + 3] > 127) px.push(i, j)
  const P = Array.from({ length: count }, (_, i) => { const k = Math.floor(rnd(i + 5) * (px.length / 2)); return [px[k * 2], px[k * 2 + 1]] }), cell = 12, gw = Math.ceil(w / cell)
  for (let it = 0; it < 26; it++) {
    const G = new Map<number, number[]>(); P.forEach(([u, v], i) => { const k = Math.floor(v / cell) * gw + Math.floor(u / cell); G.has(k) ? G.get(k)!.push(i) : G.set(k, [i]) })
    const S = P.map(() => [0, 0, 0])
    for (let q = 0; q < px.length; q += 2) { const u = px[q], v = px[q + 1], cu = Math.floor(u / cell), cv = Math.floor(v / cell); let best = -1, bd = 1e9
      for (let R = 1; R < 7 && best < 0; R++) for (let dv = -R; dv <= R; dv++) for (let du = -R; du <= R; du++) for (const i of G.get((cv + dv) * gw + cu + du) ?? []) { const e = (P[i][0] - u) ** 2 + (P[i][1] - v) ** 2; if (e < bd) { bd = e; best = i } }
      if (best >= 0) { S[best][0] += u; S[best][1] += v; S[best][2]++ } }
    S.forEach((s, i) => { if (s[2]) P[i] = [s[0] / s[2], s[1] / s[2]] })
  }
  return P.map(([u, v]) => [(u - w / 2) / 380, -(v - 165) / 380]) // in ems, middle at 0
}
const spot = figures('1,415', real.length)
// Left goes to left: each world takes the place nearest its own side of the map, so paths do not cross in the middle.
const order = [...real].sort((i, j) => home[i * 4] - home[j * 4]), slots = spot.map((p, k) => ({ p, k })).sort((u, v) => u.p[0] - v.p[0])
const goal = new Map<number, number[]>(); for (let s = 0; s < order.length; s += 24) { const I = order.slice(s, s + 24).sort((i, j) => home[j * 4 + 2] - home[i * 4 + 2]), L = slots.slice(s, s + 24).sort((u, v) => u.p[1] - v.p[1]); I.forEach((i, k) => goal.set(i, L[k].p)) }
export const EM = 47
const v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Vector3()
export type Board = { o: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 }
/** `clear`: how far round Tatooine nothing else is drawn. `t` null: on the map. */
export function worlds(T: THREE.Vector3, clear: number, t: number | null, b?: Board, thick = 1) {
  const A = a.array as Float32Array, tt = world('Tatooine').id
  for (let i = 0; i < n; i++) {
    const k = i * 4, x = home[k], z = home[k + 2]; let r = home[k + 3]
    if (clear > 0 && idOf[i] !== tt) { const d = Math.hypot(x - T.x, z - T.z); r *= soft(clamp((d - clear) / 6 + 1)) }
    v.set(x, 0, z)
    const gl = t !== null && goal.get(i)
    if (gl && b) {
      const d = Math.hypot(x - g.core.x, z - g.core.z), s = 8.62 + 0.42 * clamp(d / 105) + 0.14 * rnd(i), e = both(at(t!, s, s + 1.02 - 0.1 * rnd(i + 9)), 2.6)
      w.copy(b.o).addScaledVector(b.x, gl[0] * EM).addScaledVector(b.y, gl[1] * EM).addScaledVector(b.z, (rnd(i + 77) - 0.5) * 5 * thick + Math.sin(t! * 1.3 + i) * 0.12)
      // Up off the map in a rising turn, then to its place.
      const arc = Math.sin(Math.PI * e), an = 0.9 * (1 - e) * arc
      v.lerp(w, e); q.set(v.x - g.core.x, 0, v.z - g.core.z); v.x += (q.x * Math.cos(an) - q.z * Math.sin(an) - q.x) * 0.6; v.z += (q.x * Math.sin(an) + q.z * Math.cos(an) - q.z) * 0.6; v.addScaledVector(b.z, -10 * arc * (rnd(i + 3) - 0.3))
      r = lerp(r, 0.60 * (0.88 + 0.26 * rnd(i + 41)), e)
    }
    A[k] = v.x; A[k + 1] = v.y; A[k + 2] = v.z; A[k + 3] = r
  }
  a.needsUpdate = true
}
export const count = real.length

/** When each world reaches its place in the number, and how far left or right that is. For the sound. */
export const landings = real.map((i) => { const k = i * 4, d = Math.hypot(home[k] - g.core.x, home[k + 2] - g.core.z), s = 8.62 + 0.42 * clamp(d / 105) + 0.14 * rnd(i); return [+(s + 0.88 * (1.02 - 0.1 * rnd(i + 9))).toFixed(3), +goal.get(i)![0].toFixed(3)] })
