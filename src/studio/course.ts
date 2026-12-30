/** The way between worlds along the drawn lanes, for paths and for the camera to ride. */
import { exitsOf, type Exit } from '../data/network.ts'
import type { Lanes, Planet } from '../types.ts'

const known = new WeakMap<Lanes, Map<number, Exit[]>>()
const waysOut = (lanes: Lanes, i: number) => { let m = known.get(lanes); if (!m) known.set(lanes, (m = new Map())); let e = m.get(i); if (!e) m.set(i, (e = exitsOf(lanes, i))); return e }

/** x, z pairs from one world to the next along the shortest lanes, or straight where no lane leads there. `ids` are world ids, in order. */
export function course(lanes: Lanes, planets: Planet[], ids: number[], straight = false): number[] {
  const at = ids.map((id) => planets.findIndex((p) => p.id === id)).filter((i) => i >= 0), out: number[] = []
  const put = (x: number, z: number) => { const n = out.length; if (!n || Math.hypot(out[n - 2] - x, out[n - 1] - z) > 1e-3) out.push(x, z) }
  at.forEach((to, k) => {
    if (!k) return put(planets[to].x, planets[to].z)
    const legs = straight ? null : shortest(lanes, planets, at[k - 1], to)
    for (const leg of legs ?? []) { for (let i = 0; i < leg.pts.length; i += 2) put(leg.pts[i], leg.pts[i + 1]); put(planets[leg.to].x, planets[leg.to].z) }
    put(planets[to].x, planets[to].z)
  })
  return out
}

function shortest(lanes: Lanes, planets: Planet[], a: number, b: number): Exit[] | null {
  const far = new Map([[a, 0]]), from = new Map<number, [number, Exit]>(), open = new Set([a]), goal = planets[b]
  const left = (i: number) => Math.hypot(planets[i].x - goal.x, planets[i].z - goal.z)
  while (open.size) {
    let u = -1, best = Infinity
    for (const i of open) { const s = far.get(i)! + left(i); if (s < best) { best = s; u = i } }
    // Two worlds may be printed on one dot: standing on either is arriving.
    if (u === b || left(u) < 0.02) { const legs: Exit[] = []; while (u !== a) { const [p, e] = from.get(u)!; legs.unshift(e); u = p } return legs }
    open.delete(u)
    for (const e of waysOut(lanes, u)) {
      let d = 0, x = planets[u].x, z = planets[u].z
      for (let i = 0; i < e.pts.length; i += 2) { d += Math.hypot(e.pts[i] - x, e.pts[i + 1] - z); x = e.pts[i]; z = e.pts[i + 1] }
      d += Math.hypot(planets[e.to].x - x, planets[e.to].z - z) + far.get(u)!
      if (d < (far.get(e.to) ?? Infinity)) { far.set(e.to, d); from.set(e.to, [u, e]); open.add(e.to) }
    }
  }
  return null
}
/** Its length, scene units. One is 500 light years. */
export const long = (pts: number[]) => { let d = 0; for (let i = 2; i < pts.length; i += 2) d += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); return d }
