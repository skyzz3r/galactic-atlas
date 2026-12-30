/** How a world is painted. Written by scripts/looks.mjs, read by galaxy/planets.ts. */
export type Look = {
  /** 0 solid, 1 gas giant, 2 city-world. */
  t: number
  biome: string
  /** Low, middle and high ground, and sea. */
  c: [string, string, string, string]
  /** Atmosphere colour; empty when airless. */
  a: string
  /** Sea, ice, cloud, city, lava, crater, ring, roughness, each 0..1. */
  p: number[]
  /** 'canon' as shown on screen · 'lore' from its article · 'inferred' nothing is recorded. */
  src: 'canon' | 'lore' | 'inferred'
}

/** One world, as the plate prints it. */
export type Planet = {
  id: number
  name: string
  /** Scene coordinates on the galactic disc, in grid-squares × 10. */
  x: number
  z: number
  /** The printed square its dot is in, e.g. "R-16". */
  grid: string
  /** The legend index's square, only where it differs from the dot's. */
  gridAtlas: string | null
  gx: number
  gy: number
  /** The printed region it lies in. */
  region: string
  sector: string | null
  sun: string | null
  suns: number | null
  moons: number | null
  position: number | null
  /** Light years from the Core. */
  distance: number | null
  /** Standard hours. */
  day: number | null
  /** Standard days. */
  year: number | null
  /** Kilometres. */
  diameter: number | null
  /** Relative to standard. */
  gravity: number | null
  image: string | null
  /** Inferred notability, drives point size and label priority. */
  n: number
  atlas: boolean
  /** What the plate's symbol stands for: a ring, a square, a diamond. */
  kind?: 'world' | 'nebula' | 'cluster' | 'belt' | 'station' | 'ringworld'
  /** Printed large and in orange. */
  big?: boolean
  look?: Look | null
  climate?: string | null
  terrain?: string | null
  species?: string | null
  population?: string | null
  /** Title of the Wookieepedia article its facts came from. */
  page?: string | null
  /** Republic or Separatist in the Clone Wars, by the powers its article lists; null where it lists neither. */
  side?: 'rep' | 'cis' | null
  /** Its dot on the plate, image px. */
  px?: number
  py?: number
}

/**
 * The hyperlanes, traced along the plate's own ink.
 *
 * `lanes` is the whole drawn network. `routes` are the 43 the legend names, each a
 * path through that network that passes its own numbered badge. Stops index planets.
 */
export type Lanes = {
  lanes: { trunk: boolean; pts: number[]; stops: number[]; at: number[] }[]
  routes: { n: number; name: string; main: boolean; stops: number[]; pts: number[]; badge: [number, number]; off: number }[]
}

/** One printed border, as a closed ring of scene x/z pairs. */
export type RegionShape = { name: string; ring: number[]; label: [number, number] }
