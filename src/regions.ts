/**
 * Region colours, taken from the printed plate.
 *
 * Seven regions are shells measured outward from the core, so their colours are a
 * ramp: pale gold, through orange and rose, to the blue of the Outer Rim. The three
 * enclaves the plate outlines separately, and the two regions beyond the last line,
 * get hues from outside that ramp.
 */
export const REGION_ORDER = [
  'Deep Core', 'Core', 'Colonies', 'Inner Rim Territories', 'Expansion Region', 'Mid Rim Territories', 'Outer Rim Territories',
  'Hutt Space', 'Bothan Space', 'Corporate Sector', 'Unknown Regions', 'Wild Space',
] as const

export const REGION_COLOR: Record<string, string> = {
  'Deep Core': '#ffe2a0',
  Core: '#ffc274',
  Colonies: '#f59a5c',
  'Inner Rim Territories': '#e08a86',
  'Expansion Region': '#b48ad0',
  'Mid Rim Territories': '#7f9cf0',
  'Outer Rim Territories': '#3f9cf5',
  'Hutt Space': '#9ccf5a',
  'Bothan Space': '#5fd6c0',
  'Corporate Sector': '#d7dde6',
  'Unknown Regions': '#b0a288',
  'Wild Space': '#8791a3',
}

/** What the plate prints. Nobody says "Territories" out loud. */
export const shortName = (region: string) => region.replace(' Territories', '')

export const colorOf = (region: string) => REGION_COLOR[region] ?? REGION_COLOR['Wild Space']
