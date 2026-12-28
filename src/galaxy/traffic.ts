/** What flies the trade routes: each ship's real length in metres (Wookieepedia). */
export const FLEET = { cr90: 150, hammerhead: 117, gr75: 90, u55: 22.6, nu: 18.9 } as const
export type Hull = keyof typeof FLEET
export const HULLS = Object.keys(FLEET) as Hull[]

/** Length on the map, by the square root of the real one: 8 to 1 is eased to 2.8 to 1, or the shuttles would be specks. A Venator is over twice the longest of them. */
export const drawn = (h: Hull) => 0.0094 * FLEET[h] ** 0.5

/**
 * Who takes each of `n` places on the lanes. A ship is as common as it is short: a shuttle
 * an eighth the length of a corvette is seen eight times as often. `seed` (0 to 1) decides
 * what a quiet world, with room for less than one corvette, happens to get.
 */
export function roster(n: number, seed: number): Hull[] {
  const all = HULLS.reduce((a, h) => a + 1 / FLEET[h], 0)
  return Array.from({ length: n }, (_, i) => {
    let u = ((i + seed) / n) * all
    return HULLS.find((h) => (u -= 1 / FLEET[h]) < 0) ?? 'nu'
  })
}
