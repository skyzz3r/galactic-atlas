/**
 * Turn what the lore says about a world into how the renderer should paint it.
 *
 * look = { t, biome, c:[low, mid, high, sea], a, p:[sea, ice, cloud, city, lava, crater, ring, rough], src }
 *   t    0 solid · 1 gas giant · 2 city-world
 *   c    colours, a = atmosphere colour ('' = airless)
 *   p    0..1 strengths
 *   src  'canon' hand recipe for a world the films show · 'lore' from its article's
 *        climate/terrain · 'inferred' nothing recorded, picked deterministically
 */
export const hash = (s) => {
  let h = 2166136261
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 15
  h = Math.imul(h, 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

//            low        mid        high       sea        atmosphere   sea  ice  cld  cty  lav crt rng rgh
const B = {
  desert:    ['#c79a62', '#a26a3c', '#e2c190', '#4d6a6e', '#e8b98a', [0.02, 0.06, 0.12, 0.05, 0, 0.12, 0, 0.55]],
  badlands:  ['#9c5a3a', '#6f3a2a', '#c98f5e', '#54423a', '#d99a78', [0.0, 0.03, 0.10, 0.04, 0, 0.25, 0, 0.75]],
  ice:       ['#dfe9f2', '#a9c0d4', '#ffffff', '#3b6a92', '#bfdcff', [0.18, 0.95, 0.38, 0.03, 0, 0.08, 0, 0.6]],
  tundra:    ['#8b8f7c', '#6a6d63', '#e6ecf0', '#3a5d78', '#b7d0e6', [0.30, 0.62, 0.42, 0.06, 0, 0.05, 0, 0.6]],
  ocean:     ['#5d8a55', '#8c8a58', '#cfc79c', '#17507f', '#7db8f0', [0.86, 0.16, 0.52, 0.06, 0, 0, 0, 0.5]],
  jungle:    ['#2f6b34', '#4c7f38', '#80804a', '#1c5a6e', '#9fd6c0', [0.42, 0.04, 0.55, 0.05, 0, 0, 0, 0.55]],
  forest:    ['#3d6f3b', '#5d7a42', '#8d8a6a', '#235f86', '#9ccdf0', [0.46, 0.14, 0.46, 0.09, 0, 0, 0, 0.6]],
  swamp:     ['#55683c', '#3d5134', '#7a7a4a', '#33493f', '#a9bd8c', [0.40, 0.02, 0.62, 0.04, 0, 0, 0, 0.5]],
  temperate: ['#6d8b47', '#8b8a52', '#a89a7c', '#1f5c92', '#8ec4f5', [0.54, 0.20, 0.45, 0.16, 0, 0, 0, 0.6]],
  savanna:   ['#a89a55', '#8a7a42', '#c2b07e', '#2b6687', '#b7cfe0', [0.30, 0.10, 0.32, 0.10, 0, 0.02, 0, 0.6]],
  mountain:  ['#7d7a66', '#5f6350', '#d9dbd8', '#2c5a78', '#a9c4dd', [0.24, 0.30, 0.38, 0.10, 0, 0.04, 0, 0.85]],
  barren:    ['#8d8378', '#665d55', '#b5aa9c', '#4a4540', '', [0.0, 0.04, 0.0, 0.03, 0, 0.8, 0, 0.7]],
  volcanic:  ['#2b2422', '#3d322e', '#5b4d46', '#ff5a14', '#c9603a', [0.24, 0, 0.22, 0.05, 1.0, 0.1, 0, 0.8]],
  toxic:     ['#8b8a3c', '#6a6e35', '#b9ae5c', '#66752c', '#cfd070', [0.28, 0, 0.72, 0.08, 0, 0.05, 0, 0.5]],
  crystal:   ['#7fb0c4', '#5a86a8', '#d4eef2', '#2f5c86', '#a6e0ee', [0.12, 0.35, 0.24, 0.05, 0, 0.1, 0, 0.95]],
  city:      ['#7c7466', '#5b564e', '#a69a86', '#2a4258', '#c9c3e0', [0.10, 0.12, 0.30, 1.0, 0, 0, 0, 0.4]],
  gas:       ['#d8a878', '#b77a52', '#f0dcc0', '#8c4a36', '#f0c8a0', [0, 0, 0, 0, 0, 0, 0, 0.5]],
}
const GAS = [
  ['#d8a878', '#b77a52', '#f0dcc0', '#8c4a36', '#f0c8a0'],
  ['#7fa6c8', '#4f7aa8', '#d2e6f2', '#2f4f80', '#a8d0f5'],
  ['#c9b48a', '#9c8a66', '#efe4c4', '#6f6048', '#e8d8a8'],
  ['#a87a9c', '#76527c', '#dcb8cc', '#4c3560', '#d8a8d8'],
  ['#7fae9c', '#4f8074', '#cfe6d8', '#2e5a56', '#a8e0cc'],
]

/** Worlds everyone has seen on screen get what the screen showed. */
const pick = (biome, c = {}, p = {}) => ({ biome, c, p })
const CANON = {
  Coruscant: pick('city', { low: '#7f7a74', mid: '#55524f', high: '#c2b79f', sea: '#4a4642', atm: '#e8c49a' }, { sea: 0.02, ice: 0.1, cloud: 0.16 }),
  'Hosnian Prime': pick('city', { atm: '#a8c8f0' }, { sea: 0.3, city: 0.8 }),
  Taris: pick('city', {}, { sea: 0.12 }),
  Denon: pick('city'),
  'Nar Shaddaa': pick('city', { atm: '#c8d890' }),
  Corellia: pick('temperate', {}, { city: 0.7, sea: 0.55 }),
  Tatooine: pick('desert', { low: '#d6a867', mid: '#b67c45', high: '#eccf9a', atm: '#f0c498' }, { sea: 0, ice: 0, cloud: 0.08 }),
  'Maldo Kreis': pick('ice', {}, { sea: 0.05 }),
  Hoth: pick('ice', { low: '#e8f0f6', mid: '#b7cbdc', high: '#ffffff', sea: '#5f8fb5' }, { sea: 0.05, ice: 1, cloud: 0.45 }),
  Bespin: pick('gas', { low: '#ecc6a8', mid: '#dba48a', high: '#fbeadb', sea: '#c08070', atm: '#ffd2b4' }),
  Mustafar: pick('volcanic', { low: '#1c1514', mid: '#2e211e', high: '#4a3a34', sea: '#ff4a08', atm: '#ff6a30' }, { sea: 0.34 }),
  Nur: pick('ocean', { sea: '#123a5c' }, { sea: 0.98 }),
  Endor: pick('forest', { low: '#2f6236', mid: '#4d7440', high: '#7f8560', sea: '#2a668c' }, { sea: 0.3, cloud: 0.5 }),
  'Kef Bir': pick('ocean', { sea: '#2a5a6e', low: '#7c8a5a' }, { sea: 0.82, cloud: 0.6 }),
  Naboo: pick('temperate', { low: '#4f8246', mid: '#7a9455', sea: '#2468a0' }, { sea: 0.5, cloud: 0.58 }),
  Kamino: pick('ocean', { sea: '#10293f', atm: '#7896b0' }, { sea: 1, cloud: 0.95, ice: 0.05 }),
  Geonosis: pick('desert', { low: '#b5562e', mid: '#8a3a20', high: '#d98a58', atm: '#f0966a' }, { sea: 0, ice: 0, ring: 1, crater: 0.3 }),
  Dagobah: pick('swamp', { low: '#4a5c38', mid: '#35472e', sea: '#3a4a3a', atm: '#b8c49c' }, { cloud: 0.86 }),
  Kashyyyk: pick('jungle', { low: '#2f7038', mid: '#558a40', sea: '#1f6a8c' }, { sea: 0.45 }),
  Alderaan: pick('temperate', { low: '#6f9a62', mid: '#9aa07a', high: '#f0f4f4', sea: '#2a72b8' }, { sea: 0.56, ice: 0.34, cloud: 0.6 }),
  Yavin: pick('gas', { low: '#c8744a', mid: '#9c4a30', high: '#eab488', sea: '#742c20', atm: '#f0a070' }),
  Jakku: pick('desert', { low: '#cfae7e', mid: '#ab8557', high: '#e6cfa2' }, { sea: 0, cloud: 0.1 }),
  Scarif: pick('ocean', { sea: '#127a94', low: '#d8cf9c', mid: '#4d8a4a', atm: '#8ae0f0' }, { sea: 0.8, cloud: 0.4 }),
  Jedha: pick('desert', { low: '#a88468', mid: '#7f5f4c', high: '#d9cabb', atm: '#d8c0b0' }, { ice: 0.42 }),
  Crait: pick('desert', { low: '#f0ece6', mid: '#d8cfc6', high: '#ffffff', sea: '#a82018', atm: '#e8e0dc' }, { sea: 0.2, cloud: 0.12 }),
  Exegol: pick('barren', { low: '#1a2530', mid: '#10171f', high: '#34485a', atm: '#3f6ca8' }, { cloud: 0.86, crater: 0.1 }),
  'Ahch-To': pick('ocean', { sea: '#1a5a84' }, { sea: 0.95, cloud: 0.5 }),
  Lothal: pick('savanna', { low: '#a8a060', mid: '#7f8a50', sea: '#2a6a94' }, { sea: 0.34 }),
  Mandalore: pick('barren', { low: '#b9bdb4', mid: '#8a9088', high: '#dfe2dc', atm: '#c8d8d0' }, { cloud: 0.3, crater: 0.35, city: 0.1 }),
  Kessel: pick('badlands', { low: '#a8784a', mid: '#6f6a3c', high: '#c8a87a', atm: '#c8c890' }, { cloud: 0.4 }),
  Ryloth: pick('badlands', { low: '#a8704a', mid: '#7a4c38', high: '#cfa078' }),
  Utapau: pick('desert', { low: '#b8a888', mid: '#8f8068', high: '#d8ccb0', atm: '#c8d0d8' }, { crater: 0.6 }),
  Mygeeto: pick('crystal', { low: '#a8c0d8', mid: '#7a94b4', high: '#eef6fc' }, { ice: 0.6 }),
  Felucia: pick('jungle', { low: '#5a8a4a', mid: '#8a5a8a', high: '#c88a9a', sea: '#2f7a7a', atm: '#c8e0a8' }),
  'Cato Neimoidia': pick('forest', { atm: '#d8d8c0' }, { cloud: 0.85 }),
  Dathomir: pick('badlands', { low: '#8a2f22', mid: '#5a1f1c', high: '#b8543a', atm: '#e87058' }, { cloud: 0.4, sea: 0.08 }),
  Ilum: pick('ice', { sea: '#4a86b8' }, { ice: 1 }),
  Malachor: pick('barren', { low: '#4a4a4c', mid: '#2e2e32', high: '#6e6c6a', atm: '#8a8a94' }, { cloud: 0.2 }),
  Moraband: pick('badlands', { low: '#a8482c', mid: '#7a3020', high: '#c87850' }),
  'Nal Hutta': pick('swamp', { low: '#7a7a42', mid: '#5c5a34', sea: '#4a4a2c', atm: '#c8c880' }),
  'Mon Calamari': pick('ocean', { sea: '#1464a8' }, { sea: 0.95 }),
  Umbara: pick('barren', { low: '#2a2838', mid: '#1c1a28', high: '#4a4668', sea: '#3a2a68', atm: '#5a4f8c' }, { cloud: 0.5, crater: 0.1 }),
  Christophsis: pick('crystal', { low: '#4a8a94', mid: '#2f6a7c', high: '#a8e8e8' }, { city: 0.3 }),
  'Concord Dawn': pick('desert', {}, { crater: 1, ring: 0.6 }),
  Eadu: pick('mountain', { low: '#4a4c4e', mid: '#35383c' }, { cloud: 0.9 }),
  Sullust: pick('volcanic', {}, { sea: 0.18 }),
  Batuu: pick('forest', { low: '#4f7a50', high: '#a89c88' }),
  Takodana: pick('forest', { low: '#3f7a3a' }, { sea: 0.5 }),
  "D'Qar": pick('jungle'),
  Cantonica: pick('desert', {}, { sea: 0.14, city: 0.25 }),
  Castilon: pick('ocean', { sea: '#1c5f8c' }, { sea: 0.99 }),
  Nevarro: pick('volcanic', { low: '#4a4038', mid: '#352c28', high: '#7a6a5c' }, { sea: 0.12 }),
  'Arvala-7': pick('badlands'),
  Sorgan: pick('forest', {}, { sea: 0.52 }),
  Byss: pick('ocean', { sea: '#2a6a8a', atm: '#8ae8e0' }, { sea: 0.6, city: 0.3 }),
  Tython: pick('forest'),
  Bracca: pick('toxic', { low: '#7a6a58', mid: '#584c42', atm: '#c8b498' }, { cloud: 0.7, city: 0.3 }),
  Kijimi: pick('ice', {}, { sea: 0.05 }),
  Pasaana: pick('desert', { low: '#d8b078', mid: '#b88850' }),
  Abafar: pick('desert', { low: '#e8c8a0', mid: '#d8a878', high: '#f6e4c8' }),
  'Lola Sayu': pick('volcanic', { low: '#4a3a5a', mid: '#352a44', high: '#7a6488', atm: '#b078c8' }, { sea: 0.16, ring: 0.5 }),
  Toydaria: pick('swamp'),
  Rodia: pick('swamp', { low: '#4f7a3c', sea: '#2f6a5a' }, { sea: 0.55 }),
  // Its ring is the shipyard, which is built (galaxy/life.ts), not painted.
  Kuat: pick('temperate', {}, { city: 0.6 }),
  Vandor: pick('mountain', {}, { ice: 0.7 }),
  Corvus: pick('barren', { low: '#6a6258', mid: '#4a443e', atm: '#b0a898' }, { cloud: 0.6 }),
  Aldhani: pick('mountain', { low: '#5f7a48' }),
  Ferrix: pick('badlands', { low: '#a87858', atm: '#c8b8a8' }, { city: 0.35 }),
  Narkina: pick('ocean'),
  Onderon: pick('jungle'),
  Bothawui: pick('temperate', {}, { city: 0.4 }),
  'Polis Massa': pick('barren', {}, { crater: 1 }),
  Csilla: pick('ice'),
  Saleucami: pick('desert', { low: '#b89a6a', mid: '#8a7a50' }, { sea: 0.16 }),
  Eriadu: pick('temperate', { atm: '#c8c0a0' }, { city: 0.7 }),
  Ithor: pick('jungle'),
  Pantora: pick('tundra', {}, { city: 0.4 }),
  Seatos: pick('forest', { low: '#a8543a', mid: '#8a4030' }),
}

// First by position in the terrain text, so the article's own order decides.
const RULES = [
  ['city', /ecumenopol|city-?covered|planet-?wide cit|city-?world|megalopolis/],
  ['gas', /gas giant|gaseous|\bgas\b/],
  ['volcanic', /lava|volcan|molten|magma/],
  ['ice', /\bice\b|icy|frozen|glacier|arctic|snow|frigid/],
  ['toxic', /toxic|acid|poison|pollut|wasteland/],
  ['crystal', /crystal/],
  ['swamp', /swamp|marsh|bog\b|bayou|wetland|mudflat/],
  ['jungle', /jungle|rain ?forest/],
  ['ocean', /ocean|\bseas?\b|water world|aquatic|archipelag|islands?/],
  ['desert', /desert|dune|arid|\bsand/],
  ['forest', /forest|wood(s|land)|\btrees\b|taiga/],
  ['badlands', /canyon|mesa|badland|cliff|ravine/],
  ['savanna', /savann?ah?|steppe|prairie|grassland|grassy|farmland|agricult/],
  ['tundra', /tundra|cold/],
  ['mountain', /mountain|highland|peaks/],
  ['temperate', /temperate|plains|hills|valley|lakes?|rivers?|urban|cit(y|ies)|varied/],
  ['barren', /barren|rock|crater|airless|asteroid|cave|moon|mine/],
]
/** Mix used when no article says anything. Marked 'inferred' in the data and in the UI. */
const PRIOR = [['temperate', 18], ['barren', 16], ['desert', 14], ['forest', 11], ['ocean', 8], ['tundra', 8], ['savanna', 7], ['badlands', 6], ['ice', 5], ['gas', 4], ['swamp', 3]]

const hexToHsl = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
  const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m
  if (!d) return [0, 0, l]
  const H = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(H * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l]
}
const hslToHex = ([h, s, l]) => {
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0') }
  return '#' + f(0) + f(8) + f(4)
}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const PK = ['sea', 'ice', 'cloud', 'city', 'lava', 'crater', 'ring', 'rough']
const scan = (s) => RULES.map(([b, r]) => [b, s.search(r)]).filter((x) => x[1] >= 0).sort((a, b) => a[1] - b[1])[0]?.[0]

export function lookOf(name, lore = {}) {
  const h = (k) => hash(name + '/' + k)
  const terrain = (lore.terrain ?? '').toLowerCase(), climate = (lore.climate ?? '').toLowerCase(), lead = (lore.lead ?? '').toLowerCase()
  const canon = CANON[name]
  let biome = canon?.biome, src = canon ? 'canon' : 'lore'
  if (!biome) {
    // The class line settles gas giants; terrain comes next; the lead sentence last.
    const opening = lead.split('. ').slice(0, 2).join('. ').replace(/\b(outer|mid|inner) rim|core worlds/g, '')
    biome = /gas giant/.test((lore.class ?? '').toLowerCase()) ? 'gas' : scan(terrain) ?? scan(climate) ?? scan(opening)
    if (biome === 'temperate' && /hot|humid|tropical/.test(climate)) biome = 'jungle'
  }
  if (!biome) {
    src = 'inferred'
    let r = h('biome') * PRIOR.reduce((s, x) => s + x[1], 0)
    biome = PRIOR.find((x) => (r -= x[1]) < 0)[0]
  }
  const base = biome === 'gas' && !canon ? [...GAS[Math.floor(h('gas') * GAS.length)], B.gas[5]] : B[biome]
  const k = canon?.c ?? {}, j = canon ? 0.25 : 1
  const vary = (hex, i) => {
    if (!hex) return ''
    const c = hexToHsl(hex)
    return hslToHex([
      (c[0] + (h('hue') - 0.5) * 26 * j + (h('h' + i) - 0.5) * 10 * j + 360) % 360,
      clamp(c[1] * (1 + (h('s' + i) - 0.5) * 0.4 * j)),
      clamp(c[2] * (1 + (h('l' + i) - 0.5) * 0.24 * j), 0.04, 0.97),
    ])
  }
  const c = [k.low ?? base[0], k.mid ?? base[1], k.high ?? base[2], k.sea ?? base[3]].map(vary)
  const p = Object.fromEntries(PK.map((n, i) => [n, base[5][i]]))
  if (!canon) {
    p.sea = clamp(p.sea * (0.7 + h('sea') * 0.6))
    p.cloud = clamp(p.cloud * (0.6 + h('cloud') * 0.8))
    p.ice = clamp(p.ice * (0.6 + h('ice') * 0.8))
    p.rough = clamp(p.rough * (0.8 + h('r') * 0.4))
    const w = /(\d+(?:\.\d+)?)\s*%/.exec(lore.water ?? '')
    if (w && biome !== 'gas') p.sea = clamp(+w[1] / 100)
    const pop = /([\d.,]+)\s*(million|billion|trillion)?/.exec(lore.population ?? '')
    if (pop && biome !== 'gas') {
      const n = (parseFloat(pop[1].replace(/,/g, '')) || 0) * ({ million: 1e6, billion: 1e9, trillion: 1e12 }[pop[2]] ?? 1)
      p.city = clamp(Math.max(p.city, (Math.log10(n + 1) - 6) / 6), 0, biome === 'city' ? 1 : 0.75)
    }
    if (/\brings?\b|ringed/.test(lead) && !/ringworld/.test(lead)) p.ring = 0.8
    else if (h('ring') < (biome === 'gas' ? 0.4 : 0.02)) p.ring = 0.5 + h('rs') * 0.4
  }
  Object.assign(p, canon?.p)
  return { t: biome === 'gas' ? 1 : biome === 'city' ? 2 : 0, biome, c, a: k.atm ?? vary(base[4], 9), p: PK.map((n) => +p[n].toFixed(2)), src }
}
