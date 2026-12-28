/**
 * Trace the region borders off the plate, as printed.
 *
 * Two tools, both of which end on the centre of the printed stroke:
 *   ring()  the five inner borders are single-valued about the galactic centre,
 *           so each is the cheapest closed path through a polar unwrap;
 *   wire()  the outer borders double back on themselves, so each is a chain of
 *           cheapest pixel paths between hand-read waypoints ("live wire"). The
 *           waypoints only choose WHICH line to follow; the ink decides where it is.
 *
 * Run: node scripts/trace/borders.mjs   → trace/borders.json (plate pixels)
 */
import sharp from 'sharp'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const g = JSON.parse(readFileSync(join(ROOT, 'trace', 'plate-grid.json'), 'utf8'))
const { data, info } = await sharp(join(ROOT, g.source)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const W = info.width, H = info.height
const C = [2467, 2316] // centre of the printed Deep Core circle

const INK = {
  deep: [[255, 224, 173]], core: [[250, 209, 176]], colonies: [[231, 188, 168]], inner: [[186, 167, 176]],
  expansion: [[131, 149, 184]], mid: [[72, 118, 180], [80, 120, 176], [56, 100, 165]],
  outer: [[33, 105, 192], [45, 108, 185]], area: [[131, 149, 186], [140, 156, 196]],
}
/** Cost of standing on a pixel: 0 on the ink, ~1 off it. */
const cost = (inks, x, y) => {
  if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return 2
  const p = (y * W + x) * 3
  let best = 1e9
  for (const c of inks) { const d = Math.hypot(data[p] - c[0], data[p + 1] - c[1], data[p + 2] - c[2]); if (d < best) best = d }
  const t = best / 62
  // The pale grid rules are close to the pale border inks; make them unattractive to follow.
  const gx = ((x - g.colFirst) / g.colCell + 1000) % 1, gy = ((y - g.rowFirst) / g.rowCell + 1000) % 1
  const rule = Math.min(gx, 1 - gx) * g.colCell < 3 || Math.min(gy, 1 - gy) * g.rowCell < 3
  return Math.min(1.4, t * t + (rule ? 0.4 : 0))
}

function ring(inks, r0, r1, maxStep = 3) {
  const N = 1440, R = r1 - r0
  const cst = new Float32Array(N * R)
  for (let a = 0; a < N; a++) {
    const th = (a / N) * 2 * Math.PI
    for (let r = 0; r < R; r++) cst[a * R + r] = 0.02 + cost(inks, Math.round(C[0] + Math.cos(th) * (r0 + r)), Math.round(C[1] + Math.sin(th) * (r0 + r)))
  }
  // Two laps, keep the second: the first settles the start radius so it closes.
  const L = N * 2 + 1
  let cur = new Float32Array(R), back = new Int16Array(L * R)
  for (let i = 1; i < L; i++) {
    const nxt = new Float32Array(R).fill(1e9), a = i % N
    for (let r = 0; r < R; r++) for (let d = -maxStep; d <= maxStep; d++) {
      const q = r + d; if (q < 0 || q >= R) continue
      const v = cur[q] + Math.abs(d) * 0.06
      if (v < nxt[r]) { nxt[r] = v; back[i * R + r] = q }
    }
    for (let r = 0; r < R; r++) nxt[r] += cst[a * R + r]
    cur = nxt
  }
  let r = cur.indexOf(Math.min(...cur)); const out = new Array(N)
  let on = 0
  for (let i = L - 1; i > N; i--) { out[i % N] = r0 + r; if (cst[(i % N) * R + r] < 0.45) on++; r = back[i * R + r] }
  const sm = smooth1(out, 5)
  return { pts: sm.map((q, a) => [C[0] + Math.cos((a / N) * 2 * Math.PI) * q, C[1] + Math.sin((a / N) * 2 * Math.PI) * q]), onInk: on / N }
}
const smooth1 = (v, k) => v.map((_, i) => { let s = 0, w = 0; for (let d = -k * 2; d <= k * 2; d++) { const g = Math.exp(-(d * d) / (2 * k * k * 0.5)); s += v[(i + d + v.length) % v.length] * g; w += g } return s / w })

function wire(inks, way, close = true, corridor = 26) {
  const snap = way.map(([x, y]) => { let b = [1e9, x, y]; for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) { const X = Math.round(x + dx), Y = Math.round(y + dy); const c = (cost(inks, X, Y) + cost(inks, X + 2, Y) + cost(inks, X - 2, Y) + cost(inks, X, Y + 2) + cost(inks, X, Y - 2)) / 5 + Math.hypot(dx, dy) * 0.012; if (c < b[0]) b = [c, X, Y] } return [b[1], b[2]] })
  const out = []; let on = 0, tot = 0
  const n = snap.length
  for (let s = 0; s < (close ? n : n - 1); s++) {
    const A = snap[s], B = snap[(s + 1) % n]
    const x0 = Math.min(A[0], B[0]) - corridor, y0 = Math.min(A[1], B[1]) - corridor, w = Math.abs(A[0] - B[0]) + corridor * 2 + 1, h = Math.abs(A[1] - B[1]) + corridor * 2 + 1
    const D = new Float32Array(w * h).fill(1e9), P = new Int32Array(w * h).fill(-1), done = new Uint8Array(w * h)
    const st = (A[1] - y0) * w + A[0] - x0, en = (B[1] - y0) * w + B[0] - x0
    const heap = [[0, st]]; D[st] = 0
    while (heap.length) {
      const [d, i] = pop(heap); if (done[i]) continue; done[i] = 1; if (i === en) break
      const x = i % w, y = (i / w) | 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue
        const j = Y * w + X; if (done[j]) continue
        const v = d + (0.06 + cost(inks, x0 + X, y0 + Y)) * (dx && dy ? 1.414 : 1)
        if (v < D[j]) { D[j] = v; P[j] = i; push(heap, [v, j]) }
      }
    }
    const seg = []; for (let i = en; i !== -1 && i !== st; i = P[i]) seg.push([x0 + (i % w), y0 + ((i / w) | 0)])
    seg.push(A); seg.reverse(); seg.pop()
    for (const q of seg) { tot++; if (cost(inks, q[0], q[1]) < 0.45) on++ }
    out.push(...seg)
  }
  // The cheapest path hugs the inside of curves; pull each point to the middle of the stroke.
  const c = out.map((q, i) => {
    const a = out[(i - 6 + out.length) % out.length], b = out[(i + 6) % out.length]; let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
    let s = 0, k = 0; for (let t = -7; t <= 7; t++) { const v = Math.max(0, 0.8 - cost(inks, Math.round(q[0] + nx * t), Math.round(q[1] + ny * t))); s += t * v; k += v }
    return k > 1 ? [q[0] + (nx * s) / k, q[1] + (ny * s) / k] : q
  })
  if (!close) c.push(snap[n - 1])
  const xs = close ? smooth1(c.map((q) => q[0]), 6) : c.map((q) => q[0]), ys = close ? smooth1(c.map((q) => q[1]), 6) : c.map((q) => q[1])
  return { pts: xs.map((x, i) => [x, ys[i]]), onInk: on / tot }
}
function push(h, v) { let i = h.push(v) - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break;[h[p], h[i]] = [h[i], h[p]]; i = p } }
function pop(h) { const t = h[0], l = h.pop(); if (h.length) { h[0] = l; let i = 0; for (; ;) { let a = 2 * i + 1; if (a >= h.length) break; if (a + 1 < h.length && h[a + 1][0] < h[a][0]) a++; if (h[i][0] <= h[a][0]) break;[h[i], h[a]] = [h[a], h[i]]; i = a } } return t }

const WEST = [[1677, 3041], [1671, 2967], [1664, 2873], [1659, 2731], [1655, 2560], [1655, 2453], [1659, 2327], [1670, 2115], [1686, 1972], [1702, 1910], [1729, 1785], [1770, 1671], [1798, 1605], [1839, 1524], [1884, 1445], [1912, 1410], [1970, 1369], [2023, 1341]]
const OUTER = [[2074, 1322], [2110, 1270], [2163, 1194], [2137, 1124], [2110, 1094], [2052, 1050], [2033, 1002], [2053, 959], [2096, 937], [2110, 888], [2116, 845], [2153, 782], [2210, 696], [2236, 659], [2293, 614], [2342, 614], [2383, 598], [2389, 554], [2432, 456], [2501, 370], [2538, 333], [2583, 323], [2623, 321], [2676, 299], [2771, 275], [2881, 309], [2926, 327], [2996, 350], [3049, 374], [3102, 425], [3130, 484], [3112, 517], [3073, 529], [3051, 543], [3043, 578], [3049, 643], [3065, 656], [3159, 659], [3241, 653], [3312, 636], [3384, 650], [3450, 655], [3499, 686], [3518, 686], [3517, 631], [3539, 598], [3568, 592], [3670, 616], [3690, 627], [3780, 631], [3841, 655], [3868, 700],
[3948, 705], [3993, 720], [4022, 723], [4046, 753], [4042, 802], [4033, 835], [4040, 876], [4046, 929], [4059, 955], [4083, 965], [4124, 962], [4169, 976], [4218, 1014], [4267, 1088], [4336, 1175], [4373, 1259], [4378, 1290], [4418, 1324], [4432, 1361], [4442, 1402], [4476, 1434], [4531, 1475], [4531, 1520], [4513, 1569], [4492, 1587], [4437, 1584], [4423, 1626], [4421, 1667], [4460, 1707], [4480, 1740], [4468, 1765], [4407, 1805], [4384, 1850], [4394, 1927], [4407, 2013], [4427, 2127], [4456, 2234], [4476, 2364], [4480, 2433], [4470, 2564], [4447, 2740], [4414, 2959], [4390, 3118], [4381, 3155], [4356, 3171], [4365, 3216], [4336, 3302], [4295, 3387], [4279, 3440], [4258, 3494], [4267, 3534], [4291, 3620], [4279, 3652], [4238, 3663], [4116, 3652], [4063, 3683], [4020, 3703], [4010, 3734], [3969, 3783], [3895, 3826], [3830, 3856], [3772, 3914], [3748, 3963], [3719, 4031], [3678, 4076], [3658, 4103], [3596, 4110], [3482, 4093], [3433, 4070], [3400, 4057], [3352, 4052], [3298, 4043], [3265, 4072], [3212, 4091], [3167, 4142], [3069, 4172], [3057, 4227], [3028, 4268], [2971, 4275], [2873, 4272], [2849, 4285], [2845, 4317], [2865, 4366], [2861, 4389], [2840, 4398], [2808, 4378], [2783, 4338], [2755, 4295], [2721, 4276], [2644, 4272], [2615, 4263], [2574, 4274], [2542, 4270], [2530, 4293], [2505, 4307], [2460, 4304], [2432, 4315], [2411, 4340], [2366, 4362], [2330, 4376], [2281, 4396], [2246, 4376], [2232, 4336], [2219, 4301], [2174, 4274], [2108, 4240], [2051, 4219], [1970, 4192], [1925, 4191], [1888, 4174], [1835, 4163], [1794, 4150], [1780, 4136], [1779, 4072], [1784, 4036], [1819, 3995], [1833, 3922], [1851, 3869], [1872, 3812], [1884, 3759], [1904, 3730], [1905, 3716], [1886, 3725], [1870, 3693], [1861, 3624], [1851, 3583], [1794, 3534], [1753, 3514], [1688, 3466], [1642, 3466], [1576, 3450], [1547, 3427], [1547, 3408], [1573, 3360], [1576, 3308], [1600, 3265], [1623, 3198], [1671, 3065]]
const MID = [[2074, 1322], [2264, 1281], [2374, 1275], [2476, 1279], [2583, 1288], [2676, 1310], [2770, 1343], [2812, 1365], [2890, 1404], [2957, 1446], [2996, 1475], [3061, 1511], [3102, 1517], [3159, 1510], [3228, 1491], [3320, 1476], [3368, 1461], [3499, 1453], [3596, 1442], [3662, 1438], [3760, 1447], [3841, 1463], [3890, 1490], [3911, 1520], [3948, 1581], [3965, 1642], [3970, 1716], [3965, 1818], [3957, 1907], [3948, 1972], [3937, 2076]]
const MID2 = [[3920, 2706], [3921, 2760], [3922, 2812], [3944, 2865], [3948, 2943], [3938, 3057], [3918, 3147], [3875, 3245], [3841, 3302], [3780, 3359], [3711, 3406], [3596, 3457], [3499, 3500], [3392, 3526], [3322, 3551], [3200, 3571], [3118, 3567], [3036, 3549], [2955, 3543], [2885, 3557], [2812, 3583], [2770, 3611], [2701, 3656], [2640, 3689], [2558, 3716], [2485, 3722], [2395, 3720], [2272, 3707], [2174, 3691], [2080, 3665], [2018, 3620], [1974, 3580], [1900, 3498], [1835, 3424], [1778, 3359], [1729, 3298], [1700, 3228], [1686, 3151], [1683, 3098], [1677, 3041]]
const INNER = [[2770, 1620], [2881, 1565], [2996, 1526], [3036, 1530], [3077, 1552], [3102, 1581], [3159, 1650], [3208, 1724], [3257, 1818], [3298, 1931], [3304, 1993], [3290, 2079], [3257, 2160], [3200, 2250], [3143, 2351], [3114, 2433], [3077, 2523], [3053, 2592], [3045, 2645], [3040, 2710], [3032, 2812], [3022, 2886], [2996, 2931], [2951, 2976], [2881, 3016], [2792, 3069], [2676, 3106], [2558, 3127], [2476, 3129], [2379, 3118], [2272, 3098], [2161, 3059], [2059, 3006], [1990, 2961], [1916, 2898], [1872, 2837], [1849, 2776], [1829, 2617], [1823, 2454], [1835, 2290], [1847, 2176], [1882, 2030], [1904, 1956], [1961, 1850], [2002, 1777], [2072, 1699], [2153, 1652], [2232, 1643], [2313, 1659], [2366, 1669], [2476, 1675], [2558, 1669], [2660, 1648]]
const HUTT = [[3836, 2078], [3855, 1985], [3871, 1936], [3895, 1920], [3918, 1932], [3928, 1972], [3928, 2054], [3944, 2087], [3965, 2070], [3975, 2030], [3981, 1920], [3989, 1838], [4010, 1814], [4046, 1805], [4079, 1808], [4095, 1830], [4111, 1907], [4122, 1952], [4134, 2025], [4156, 2087], [4205, 2140], [4250, 2166], [4287, 2213], [4312, 2270], [4293, 2327], [4316, 2388], [4324, 2445], [4312, 2486], [4275, 2523], [4263, 2564], [4263, 2609], [4250, 2654], [4218, 2676], [4173, 2686], [4128, 2747], [4113, 2812], [4108, 2853], [4083, 2876], [4059, 2870], [4044, 2825], [4034, 2786], [4005, 2769], [3956, 2751], [3936, 2725], [3911, 2708], [3862, 2690], [3854, 2678], [3788, 2609], [3770, 2568], [3775, 2490], [3773, 2405], [3786, 2343], [3803, 2284], [3811, 2205], [3825, 2115]]
const BOTHAN = [[3745, 2827], [3792, 2849], [3811, 2894], [3805, 2951], [3780, 2982], [3745, 2991], [3715, 2972], [3703, 2931], [3694, 2886], [3703, 2841]]
const CORP = [[3948, 705], [3993, 720], [4022, 723], [4046, 753], [4042, 802], [4030, 829], [3985, 838], [3960, 834], [3932, 827], [3903, 815], [3880, 800], [3866, 785], [3857, 765], [3859, 748], [3867, 733], [3895, 716]]

const out = {}
/** Even out the vertices, then smooth with each point weighted by how surely it is on ink,
 *  so the wobble where a world's ring covers the line is bridged by the line either side. */
function tidy(pts, inks, step = 7, sigma = 20) {
  const L = [0]; for (let i = 1; i <= pts.length; i++) { const a = pts[i - 1], b = pts[i % pts.length]; L.push(L[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])) }
  const T = L.at(-1), n = Math.round(T / step), q = []; let j = 0
  for (let i = 0; i < n; i++) { const t = (i / n) * T; while (L[j + 1] < t) j++; const f = (t - L[j]) / (L[j + 1] - L[j] || 1), a = pts[j], b = pts[(j + 1) % pts.length]; q.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]) }
  const w = q.map((p) => 0.03 + Math.max(0, 1 - cost(inks, Math.round(p[0]), Math.round(p[1])) * 2.2) ** 2), k = Math.ceil((sigma * 2.5) / step)
  return q.map((_, i) => { let x = 0, y = 0, W = 0; for (let d = -k; d <= k; d++) { const m = (i + d + n) % n, e = w[m] * Math.exp(-((d * step) ** 2) / (2 * sigma * sigma)); x += q[m][0] * e; y += q[m][1] * e; W += e } return [x / W, y / W] })
}
const ALL = { 'Deep Core': INK.deep, Core: INK.core, Colonies: INK.colonies, 'Inner Rim': INK.inner, 'Expansion Region': INK.expansion, 'Mid Rim': [...INK.mid, ...INK.outer], 'Outer Rim': [...INK.outer, ...INK.area, ...INK.mid] }
const put = (k, r) => { r.pts = tidy(r.pts, ALL[k] ?? INK.area, 7, k === 'Outer Rim' ? 11 : k === 'Mid Rim' ? 24 : 16); out[k] = r.pts.map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]); console.log(k.padEnd(18), String(r.pts.length).padStart(5), 'pts', (100 * r.onInk).toFixed(0) + '% on ink') }
put('Deep Core', ring(INK.deep, 230, 290, 1))
put('Core', ring(INK.core, 395, 465, 1))
put('Colonies', ring(INK.colonies, 530, 620, 2))
put('Inner Rim', wire(INK.inner, INNER, true, 16))
put('Expansion Region', ring(INK.expansion, 700, 1240, 6))
const west = wire([...INK.mid, ...INK.outer], WEST, false), north = wire(INK.mid, MID, false), south = wire(INK.mid, MID2, false)
// Between S-9 and S-13 the plate hides the Mid Rim line behind Hutt Space; join it straight.
put('Mid Rim', { pts: [...north.pts, ...south.pts, ...west.pts], onInk: (west.onInk + north.onInk + south.onInk) / 3 })
const outerE = wire([...INK.outer, ...INK.area], OUTER, false)
put('Outer Rim', { pts: [...outerE.pts, ...west.pts], onInk: (outerE.onInk + west.onInk) / 2 })
put('Hutt Space', wire(INK.area, HUTT)); put('Bothan Space', wire(INK.area, BOTHAN)); put('Corporate Sector', wire(INK.area, CORP))
writeFileSync(join(ROOT, 'trace', 'borders.json'), JSON.stringify({ centre: C, borders: out }))
if (process.argv[3]) {
  const [x0, y0, x1, y1] = process.argv[3].split(',').map(Number), S = +(process.argv[4] || 2), w = x1 - x0, h = y1 - y0
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * S}" height="${h * S}">` + Object.entries(out).map(([k, p]) => `<path d="M${p.map((q) => ((q[0] - x0) * S).toFixed(1) + ' ' + ((q[1] - y0) * S).toFixed(1)).join('L')}Z" fill="none" stroke="#f0f" stroke-width="1.4"/>`).join('') + '</svg>'
  await sharp(await sharp(join(ROOT, g.source)).extract({ left: x0, top: y0, width: w, height: h }).resize(w * S).toBuffer()).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).png().toFile(process.argv[2])
} else if (process.argv[2]) {
  const S = 0.4, col = { 'Deep Core': '#f0f', Core: '#0f0', Colonies: '#f0f', 'Inner Rim': '#0f0', 'Expansion Region': '#f0f', 'Mid Rim': '#ff0', 'Outer Rim': '#f00', 'Hutt Space': '#0f0', 'Bothan Space': '#0f0', 'Corporate Sector': '#0f0' }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * S)}" height="${Math.round(H * S)}">` + Object.entries(out).map(([k, p]) => `<path d="M${p.map((q) => (q[0] * S).toFixed(1) + ' ' + (q[1] * S).toFixed(1)).join('L')}Z" fill="none" stroke="${col[k]}" stroke-width="1.3"/>`).join('') + '</svg>'
  await sharp(await sharp(join(ROOT, g.source)).resize(Math.round(W * S)).toBuffer()).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).jpeg({ quality: 90 }).toFile(process.argv[2])
}
