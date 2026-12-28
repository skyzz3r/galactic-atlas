import type { Lanes, Planet } from '../types.ts'

/** Worlds the story leaves in pieces. Here and not with the wreckage (galaxy/life.ts), so that the interface can load without the scene. */
export const WRECKED = new Set(['Alderaan', 'Hosnian Prime'])

/** A neighbour one jump away, and the drawn lane that leads there from here. */
export type Exit = { to: number; pts: number[] }

/** Every world next along a lane from world `i` (an index into the shipped dataset). */
export function exitsOf(lanes: Lanes, i: number): Exit[] {
  const out = new Map<number, Exit>()
  for (const l of lanes.lanes) {
    const cum = [0]
    for (let k = 2; k < l.pts.length; k += 2) cum.push(cum.at(-1)! + Math.hypot(l.pts[k] - l.pts[k - 2], l.pts[k + 1] - l.pts[k - 1]))
    const total = cum.at(-1)!
    l.stops.forEach((s, j) => {
      if (s !== i) return
      for (const step of [-1, 1]) {
        let n = j + step
        // Worlds printed on one shared dot are the same stop; the next jump is the next dot.
        while (l.stops[n] !== undefined && Math.abs(l.at[n] - l.at[j]) * total < 0.02) n += step
        if (l.stops[n] === undefined) continue
        // Of two worlds on the next dot, offer the one the plate names first.
        for (let m = n + step; l.stops[m] !== undefined && Math.abs(l.at[m] - l.at[n]) * total < 0.02; m += step) if (l.stops[m] < l.stops[n]) n = m
        if (out.has(l.stops[n])) continue
        const a = l.at[j] * total, b = l.at[n] * total, pts: number[] = []
        for (let k = 0; k < cum.length; k++) if (cum[k] > Math.min(a, b) && cum[k] < Math.max(a, b)) pts.push(l.pts[k * 2], l.pts[k * 2 + 1])
        if (step < 0) { const r: number[] = []; for (let k = pts.length - 2; k >= 0; k -= 2) r.push(pts[k], pts[k + 1]); pts.splice(0, pts.length, ...r) }
        out.set(l.stops[n], { to: l.stops[n], pts })
      }
    })
  }
  return [...out.values()]
}

export const slug = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
/** The address of a world. The one name the plate prints twice carries its square as well. */
export const slugOf = (p: Planet, all: Planet[]) => slug(p.name) + (all.find((q) => q.name === p.name) === p ? '' : '-' + slug(p.grid))
/** Every world by its address. Drawn up when first asked for: 5,444 names take a while. */
export const addresses = (all: Planet[]) => {
  let by: Map<string, number> | undefined
  return () => {
    if (by) return by
    const first = new Map<string, Planet>()
    for (const p of all) if (!first.has(p.name)) first.set(p.name, p)
    return (by = new Map(all.map((p) => [slug(p.name) + (first.get(p.name) === p ? '' : '-' + slug(p.grid)), p.id])))
  }
}
