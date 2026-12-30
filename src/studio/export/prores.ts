/**
 * Apple ProRes, one frame at a time, after SMPTE RDD 36.
 * Colours stay fractions from the conversion to the quantiser, so a gradient is rounded once and not three times: that is what keeps dark skies free of bands.
 */

export type Profile = 'apch' | 'apcn' | 'ap4h'

// What the usual encoders divide by. The first row of each says how fine flat areas and slow gradients stay.
const HQ = [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 4, 4, 4, 4, 4, 4, 5, 5, 4, 4, 4, 4, 4, 5, 5, 6, 4, 4, 4, 4, 5, 5, 6, 7, 4, 4, 4, 4, 5, 6, 7, 7]
const STANDARD = [4, 4, 5, 5, 6, 7, 7, 9, 4, 4, 5, 6, 7, 7, 9, 9, 5, 5, 6, 7, 7, 9, 9, 10, 5, 5, 6, 7, 7, 9, 9, 10, 5, 6, 7, 7, 8, 9, 10, 12, 6, 7, 7, 8, 9, 10, 12, 15, 6, 7, 7, 9, 10, 11, 14, 17, 7, 7, 9, 10, 11, 14, 17, 21]
/** Bits for a macroblock, by the size of the picture: up to 1620, 2700, 6075 macroblocks, and beyond. */
const PROFILES = {
  apch: { matrix: HQ, bits: [1566, 1216, 1070, 950] },
  apcn: { matrix: STANDARD, bits: [1042, 808, 710, 632] },
  ap4h: { matrix: HQ, bits: [2350, 1828, 1600, 1425] },
}
/** The order coefficients are written in, slowest waves first. */
const SCAN = [0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31, 32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]
/** The same for blocks that lie on their side. */
const ORDER = Int32Array.from(SCAN, (i) => ((i & 7) << 3) | (i >> 3))
const RATES = [0, 24 / 1.001, 24, 25, 30 / 1.001, 30, 50, 60 / 1.001, 60, 100, 120 / 1.001, 120]

// ---- Bits

let out = new Uint8Array(1 << 20), view = new DataView(out.buffer)
/** Next byte to write; the last bits; how many of them, fewer than eight, are not in a finished byte yet. */
let at = 0, word = 0, have = 0

/** Up to 31 bits. The whole word is stored each time, full or not: noise would make "is it full?" a bad guess for the processor every few codes. */
function put(n: number, v: number) {
  if (n > 24) { put(n - 16, v >>> 16); v &= 0xffff; n = 16 }
  word = (word << n) | v; have += n
  view.setUint32(at, word << (32 - have)); at += have >> 3; have &= 7
}
/** Fills the last byte with zeros. */
function flush() { if (have) at++; word = have = 0 }

// ---- Codes

/** Numbers below this have their codes in a table; larger ones are worked out. */
const SMALL = 512
/** A code is Rice for small numbers and exponential Golomb from `turn << rice` on. A book holds three settings in a byte, as the standard names them. */
const BOOKS = [0x04, 0x28, 0x4d, 0x70, 0xb8, 0x4c, 0x05, 0x29, 0x06, 0x0a]
function code(book: number, v: number): [bits: number, value: number] {
  const b = BOOKS[book], turn = (b & 3) + 1, rice = b >> 5, exp = (b >> 2) & 7
  if (v < turn << rice) return [(v >> rice) + 1 + rice, (1 << rice) | (v & ((1 << rice) - 1))]
  const x = v - (turn << rice) + (1 << exp), top = 31 - Math.clz32(x)
  return [2 * top - exp + turn + 1, x]
}
function write(book: number, v: number) {
  const [n, x] = code(book, v)
  if (n > 31) { put(n - 31, 0); put(31, x) } else put(n, x)
}
/** Each code above five bits that say how long it is. */
const CODES = new Int32Array(BOOKS.length * SMALL)
for (let b = 0; b < BOOKS.length; b++) for (let v = 0; v < SMALL; v++) { const [n, x] = code(b, v); CODES[b * SMALL + v] = (x << 5) | n }
/** Where in that table the codes for the next run start, by the last run; and for the next level, by the last level. */
const RUNS = Int32Array.from({ length: SMALL }, (_, i) => SMALL * ([8, 8, 6, 6, 0, 7, 7, 7, 7, 1, 1, 1, 1, 1, 1][i] ?? 5))
const LEVELS = Int32Array.from({ length: SMALL }, (_, i) => SMALL * ([0, 9, 6, 8, 0, 1, 1, 1, 1][i] ?? 5))

// ---- Colours and waves

/*
 * The steps that do the same to every pixel are WebAssembly, which does four numbers at a time: that is several times as fast as plain JavaScript.
 * It is put together here. Each of these small functions stands for one instruction, and is given the code of what it works on.
 */
type Code = (number | Code)[]
const flat = (c: Code): number[] => c.flatMap((x) => (typeof x === 'number' ? x : flat(x)))
const leb = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...leb(n >>> 7)])
const simd = (op: number, ...more: number[]): Code => [0xfd, ...leb(op), ...more]
const get = (l: number): Code => [0x20, ...leb(l)], set = (l: number, x: Code): Code => [x, 0x21, ...leb(l)]
/** Whole numbers, one at a time. */
const int = (n: number): Code => [0x41, ...(n < 64 ? [n] : [(n & 127) | 128, ...int(n >> 7).slice(1)])]
const plus = (a: Code, b: Code): Code => [a, b, 0x6a], minus = (a: Code, b: Code): Code => [a, b, 0x6b], product = (a: Code, b: Code): Code => [a, b, 0x6c], up = (a: Code, by: number): Code => [a, int(by), 0x74]
/** Four numbers at a time. */
const load = (p: Code, at: number): Code => [p, simd(0, 2, ...leb(at))], store = (p: Code, at: number, x: Code): Code => [p, x, simd(11, 2, ...leb(at))]
const add = (a: Code, b: Code): Code => [a, b, simd(0xe4)], sub = (a: Code, b: Code): Code => [a, b, simd(0xe5)], mul = (a: Code, b: Code): Code => [a, b, simd(0xe6)]
/** Four times the same number; and all four times a number. */
const four = (x: number): Code => [0x43, ...new Uint8Array(Float32Array.of(x).buffer), simd(0x13)], times = (a: Code, x: number) => mul(a, four(x))
/** The same for whole ones. */
const wide = (x: Code): Code => [x, simd(0x11)], both = (a: Code, b: Code): Code => [a, b, simd(0x4e)], either = (a: Code, b: Code): Code => [a, b, simd(0x50)], sum = (a: Code, b: Code): Code => [a, b, simd(0xae)]
/** Four of the eight numbers in `a` and `b`. */
const mix = (a: Code, b: Code, ...lanes: number[]): Code => [a, b, simd(13, ...lanes.flatMap((l) => [l * 4, l * 4 + 1, l * 4 + 2, l * 4 + 3]))]
/** Rows to columns, of four by four. */
const turn = ([a, b, c, d]: Code[], keep: (x: Code) => Code) => {
  const [ab, cd, AB, CD] = [mix(a, b, 0, 4, 1, 5), mix(c, d, 0, 4, 1, 5), mix(a, b, 2, 6, 3, 7), mix(c, d, 2, 6, 3, 7)].map(keep)
  return [mix(ab, cd, 0, 1, 4, 5), mix(ab, cd, 2, 3, 6, 7), mix(AB, CD, 0, 1, 4, 5), mix(AB, CD, 2, 3, 6, 7)].map(keep)
}

/** A function of four numbers, the first two always addresses. It returns the second as it is at the end. `keep` works something out once, and gives the code to have it again. With `steps` it is done over and over: the addresses go up by that many bytes, and the third number, a count, down, until it is zero. */
function kernel(write: (from: Code, to: Code, third: Code, fourth: Code, keep: (x: Code) => Code) => Code, steps?: [number, number, number]) {
  const kept: Code = []
  let n = 4
  const end = write(get(0), get(1), get(2), get(3), (x) => { kept.push(set(n, x)); return get(n++) })
  const code = steps ? [0x03, 0x40, kept, end, set(0, plus(get(0), int(steps[0]))), set(1, plus(get(1), int(steps[1]))), set(2, minus(get(2), int(steps[2]))), get(2), 0x0d, 0, 0x0b] : [kept, end]
  const all = [1, ...leb(n - 4), 0x7b, ...flat([code, get(1)]), 0x0b]
  return [...leb(all.length), ...all]
}

/**
 * What lies where in its memory, in bytes: the factors for each coefficient; how to move what is not zero to the front; light and two colours of a slice, 16 lines of 128 fractions with four more to the left;
 * their coefficients, block after block; those of one plane, rounded, in the order they are written; what of that is not zero; and a row of the picture.
 */
const FRONT = 256, PLANES = 512, LINE = 132 * 4, PLANE = 16 * LINE, WAVES = PLANES + 3 * PLANE, ROUND = WAVES + 3 * 8192, FOUND = ROUND + 8208, STRIP = FOUND + 8208

/** Four pixels to Y'CbCr after BT.709, on the scale of 10 bits, with its middle at zero. */
const colours = (deep: boolean) => kernel((from, to, _n, _, keep) => {
  const most = deep ? 65535 : 255, k = 1 / most, p = keep(load(from, 0)), q = deep ? keep(load(from, 16)) : p, rg = deep ? keep(mix(p, q, 0, 2, 4, 6)) : p, ba = deep ? keep(mix(p, q, 1, 3, 5, 7)) : p
  const part = (x: Code, at: number): Code => [both([x, int(at), simd(0xad)], wide(int(most))), simd(0xfa)], r = keep(part(rg, 0)), g = part(rg, deep ? 16 : 8), b = keep(part(ba, deep ? 0 : 16)), l = keep(add(add(times(r, 0.2126 * k), times(g, 0.7152 * k)), times(b, 0.0722 * k)))
  return [store(to, 0, sub(times(l, 876), four(448))), store(to, PLANE, times(sub(times(b, k), l), 896 / 1.8556)), store(to, 2 * PLANE, times(sub(times(r, k), l), 896 / 1.5748))]
}, [deep ? 32 : 16, 16, 4])

/** For 4:2:2. Colour sits on every other pixel, and is the mean of it and half of each neighbour; `from` is the one to the left of the first. */
const halve = kernel((from, to) => [PLANE, 2 * PLANE].map((o) => {
  const every = (at: number) => mix(load(from, at), load(from, at + 16), 0, 2, 4, 6)
  return store(to, o, add(times(add(every(o), every(o + 8)), 0.25), times(every(o + 4), 0.5)))
}), [32, 16, 8])

/** Added to a fraction, this leaves it rounded, with the whole number in the low bits: BIAS is what else is in there. */
const MAGIC = 1.5 * 2 ** 23, BIAS = 0x4b400000
/** The cosine transform of Arai, Agui and Nakajima on a block of 8 by 8, times `factors`. It leaves the block turned on its side, which saves turning it back. */
const transform = kernel((from, to, factors, _, keep) => {
  const down = (s: Code[]) => {
    const [a0, a1, a2, a3] = [0, 1, 2, 3].map((i) => keep(add(s[i], s[7 - i]))), [a7, a6, a5, a4] = [0, 1, 2, 3].map((i) => keep(sub(s[i], s[7 - i])))
    const e0 = keep(add(a0, a3)), e3 = keep(sub(a0, a3)), e1 = keep(add(a1, a2)), e2 = sub(a1, a2), z1 = keep(times(add(e2, e3), Math.SQRT1_2))
    const o0 = keep(add(a4, a5)), o1 = add(a5, a6), o2 = keep(add(a6, a7)), z5 = keep(times(sub(o0, o2), 0.3826834323650898)), z2 = keep(add(times(o0, 0.5411961001461969), z5)), z4 = keep(add(times(o2, 1.3065629648763766), z5)), z3 = keep(times(o1, Math.SQRT1_2)), z6 = keep(add(a7, z3)), z7 = keep(sub(a7, z3))
    return [add(e0, e1), add(z6, z4), add(e3, z1), sub(z7, z2), sub(e0, e1), add(z7, z2), sub(e3, z1), sub(z6, z4)].map(keep)
  }
  const [left, right] = [0, 16].map((x) => down([0, 1, 2, 3, 4, 5, 6, 7].map((y) => keep(load(from, y * LINE + x))))), magic = keep(four(MAGIC))
  return [0, 4].map((v) => down([...turn(left.slice(v, v + 4), keep), ...turn(right.slice(v, v + 4), keep)]).map((x, u) => store(to, u * 32 + v * 4, add(mul(x, load(factors, u * 32 + v * 4)), magic))))
})

/** Divides four blocks by the quantiser (`m` is 32768 over it), and puts them in the order they are written: the first coefficient of every block, then the second of every block. `gap` is how many bytes there are of each. */
const quantise = kernel((from, to, m, gap, keep) => {
  const by = keep(wide(m)), half = keep(wide(int(0x20000))), bias = keep(wide(int(BIAS))), rows: Code[] = []
  for (let i = 0; i < 64; i += 4) turn([0, 1, 2, 3].map((b) => keep([sum([[load(from, b * 256 + i * 4), bias, simd(0xb1)], by, simd(0xb5)], half), int(18), simd(0xac)])), keep).forEach((x, j) => { rows[i + j] = x })
  // From first to last: with fewer than four blocks, what is too much is written over by the next.
  return Array.from(ORDER, (i, at) => store(plus(to, product(gap, int(at))), 0, rows[i]))
})
/** Goes through them and writes down what is not zero, its place above and its value in the lower 16 bits. Nothing is asked: in noise "is it zero?" would be a bad guess for the processor every other time. */
const sift = kernel((from, to, _n, _, keep) => {
  const x = keep(load(from, 0)), place = keep(sum(wide(up(minus(from, int(ROUND)), 14)), load(int(FRONT), 0)))
  return [
    set(3, [x, wide(int(0)), simd(0x38), simd(0xa4)]),
    store(to, 0, [either(place, both(x, wide(int(0xffff)))), load(up(get(3), 4), FRONT), simd(14)]),
    set(1, plus(to, up([get(3), 0x69], 2))),
  ]
}, [16, 0, 4])

const section = (id: number, ...body: number[]) => [id, ...leb(body.length), ...body], name = (s: string) => [s.length, ...Array.from(s, (c) => c.charCodeAt(0))], kernels = { bytes: colours(false), words: colours(true), halve, transform, quantise, sift }, count = Object.keys(kernels).length
const program = new WebAssembly.Module(Uint8Array.from([
  0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...section(1, 1, 0x60, 4, 0x7f, 0x7f, 0x7f, 0x7f, 1, 0x7f), ...section(2, 1, ...name('o'), ...name('m'), 2, 0, 1), ...section(3, count, ...Object.keys(kernels).map(() => 0)),
  ...section(7, count, ...Object.keys(kernels).flatMap((n, i) => [...name(n), 0, i])), ...section(10, count, ...Object.values(kernels).flat()),
]))

/** All that is used again from frame to frame, for pictures of one width and depth. */
function make(w: number, deep: boolean) {
  const across = (((w + 15) >> 4) * 16 + 4) * 4, memory = new WebAssembly.Memory({ initial: Math.ceil((STRIP + 16 * across * (deep ? 2 : 1)) / 65536) }), { buffer } = memory
  // Which bytes to take, by which of four numbers are not zero. The first line, for none, says instead where the four are.
  const front = new Uint8Array(buffer, FRONT, 256)
  for (let some = 1; some < 16; some++) front.set([0, 1, 2, 3].filter((i) => (some >> i) & 1).flatMap((i) => [i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 3]), some * 16)
  new Int32Array(buffer, FRONT, 4).set([0, 1 << 16, 2 << 16, 3 << 16])
  return {
    w, deep, across, ...(new WebAssembly.Instance(program, { o: { m: memory } }).exports as Record<keyof typeof kernels, (from: number, to: number, c: number, d: number) => number>),
    strip: deep ? new Uint16Array(buffer, STRIP) : new Uint8Array(buffer, STRIP), factors: new Float32Array(buffer, 0, 64),
    /** Coefficients in eighths, with BIAS on top. */
    waves: [0, 1, 2].map((p) => new Int32Array(buffer, WAVES + p * 8192, 2048)),
    round: new Int32Array(buffer, ROUND, 2048), found: new Int32Array(buffer, FOUND, 2048),
  }
}
type Kit = ReturnType<typeof make>
let kit: Kit | null = null
const cover = new Uint16Array(2048)

/** What each coefficient is multiplied by: the transform leaves its own factors in, to be taken out together with the matrix. In eighths, and turned on its side like the block. */
const FACTORS = Object.fromEntries(Object.entries(PROFILES).map(([p, { matrix }]) => {
  const a = (i: number) => (i ? Math.cos((i * Math.PI) / 16) * Math.SQRT2 : 1)
  return [p, Float32Array.from({ length: 64 }, (_, i) => 4 / (matrix[((i & 7) << 3) | (i >> 3)] * a(i >> 3) * a(i & 7)))]
})) as Record<Profile, Float32Array>

/** The first coefficient of every block, its brightness: each as the step from the one before. */
function levels(c: Int32Array, n: number) {
  let last = c[0], sign = 0, book = 3
  write(4, last < 0 ? -2 * last - 1 : 2 * last)
  for (let b = 1; b < n; b++) {
    const v = c[b], step = v - last, turned = (step ^ sign) - sign, x = turned < 0 ? -2 * turned - 1 : 2 * turned
    write(book, x)
    book = Math.min(3, (x + 1) >> 1); sign = step >> 31; last = v
  }
}

/** All the rest, `count` that are not zero, starting after `last`: how many zeros, then what is not. Most of the time goes here, so `put` is written out, on local numbers. */
function details(found: Int32Array, count: number, last: number) {
  const out = view
  let runs = RUNS[4], sizes = LEVELS[2], p = at, w = word, h = have
  for (let j = 0; j < count; j++) {
    const f = found[j], x = (f << 16) >> 16, i = f >> 16, run = i - last - 1, sign = x >> 31, level = (x ^ sign) - sign
    last = i
    if (run < SMALL && level < SMALL) {
      const a = CODES[runs + run], b = CODES[sizes + level - 1], la = a & 31, lb = (b & 31) + 1, n = la + lb
      if (n < 25) {
        w = (w << n) | ((a >> 5) << lb) | ((b >> 5) << 1) | (sign & 1); h += n
        out.setUint32(p, w << (32 - h)); p += h >> 3; h &= 7
        runs = RUNS[run]; sizes = LEVELS[level]
        continue
      }
    }
    at = p; word = w; have = h
    write(runs / SMALL, run); write(sizes / SMALL, level - 1); put(1, sign & 1)
    p = at; w = word; h = have
    runs = RUNS[Math.min(run, SMALL - 1)]; sizes = LEVELS[Math.min(level, SMALL - 1)]
  }
  at = p; word = w; have = h
}

/** Opacity is kept exactly: 16 bits, as the step from the last one and how often it repeats. */
function opacity(n: number) {
  let last = 0xffff
  for (let i = 0; i < n;) {
    const v = cover[i], step = ((v - last) << 16) >> 16, size = Math.abs(step)
    if (step && size <= 64) put(8, ((size - 1) << 1) | (step < 0 ? 1 : 0)); else put(17, 0x10000 | (step & 0xffff))
    last = v
    let run = 0
    while (++i < n && cover[i] === v) run++
    if (!run) put(1, 1); else if (run < 16) put(5, run); else put(16, run)
  }
}

// ---- Pictures

/** Puts sixteen lines of the picture where the kernels can reach them. Beyond its edges, the last pixel goes on. */
function bring(k: Kit, px: Uint8Array | Uint16Array, h: number, y0: number) {
  const { strip, across, w } = k
  for (let y = 0; y < 16; y++) {
    const from = Math.min(h - 1, y0 + y) * w * 4, to = y * across
    strip.set(px.subarray(from, from + w * 4), to + 16)
    for (let i = 0; i < 16; i++) strip[to + i] = px[from + (i & 3)]
    for (let i = 16 + w * 4; i < across; i++) strip[to + i] = strip[to + i - 4]
  }
}

/** From pixels to coefficients, a slice of `n` macroblocks that starts `x` pixels into the strip. */
function analyse(k: Kit, x: number, n: number, full: boolean, alpha: boolean) {
  const { strip, across, transform } = k, size = strip.BYTES_PER_ELEMENT, wide = n * 16
  for (let y = 0; y < 16; y++) {
    // From four pixels further left, for the neighbours of the first.
    (k.deep ? k.words : k.bytes)(STRIP + (y * across + x * 4) * size, PLANES + y * LINE, wide + 4, 0)
    if (!full) k.halve(PLANES + y * LINE + 12, PLANES + y * LINE + 16, wide, 0)
    if (alpha) for (let i = 0, o = y * across + 16 + x * 4 + 3; i < wide; i++, o += 4) cover[y * wide + i] = strip[o] * (k.deep ? 1 : 257)
  }
  for (let m = 0; m < n; m++) for (let b = 0; b < 4; b++) transform(PLANES + 16 + m * 64 + (b & 1) * 32 + (b >> 1) * 8 * LINE, WAVES + (m * 4 + b) * 256, 0, 0)
  for (let p = 1; p < 3; p++) for (let m = 0; m < n; m++) {
    // Colour blocks go down first, then across.
    const from = PLANES + 16 + p * PLANE, to = WAVES + p * 8192
    if (full) for (let b = 0; b < 4; b++) transform(from + m * 64 + (b >> 1) * 32 + (b & 1) * 8 * LINE, to + (m * 4 + b) * 256, 0, 0)
    else for (let b = 0; b < 2; b++) transform(from + m * 32 + b * 8 * LINE, to + (m * 2 + b) * 256, 0, 0)
  }
}

// ---- How finely

/** How many of a slice's details are of each size: below an eighth, a quarter, a half, one, two, four, ... on the scale of the finest quantiser. Every third is counted, which is plenty to go by. */
const sizes = new Int32Array(16)
function tally(waves: Int32Array[], n: number, full: boolean, to: Int32Array) {
  to.fill(0)
  for (let p = 0; p < 3; p++) { const c = waves[p], end = n * (p && !full ? 128 : 256); for (let i = 1; i < end; i += 3) if (i & 63) to[32 - Math.clz32(Math.abs(c[i] - BIAS))]++ }
}
/** About how many bits a macroblock will take, from that. The four numbers are fitted to ten thousand real slices; nine in ten come out within 15 percent. */
function guess(t: Int32Array, q: number, n: number, full: boolean) {
  const all = n * (full ? 252 : 168), log = Math.log2(q)
  let some = 0, size = 0
  for (let i = 3; i < 16; i++) { const x = i - 2 - log; if (x > 0) { some += t[i] * Math.min(1, x); size += t[i] * Math.max(0, x - 1) } }
  return (some ? some * (2.55 + 0.93 * Math.log2(all / some)) + 1.65 * size : 0) * 3 / n + (full ? 34 : 23)
}
/** What a quantiser index divides by: one by one up to 128, then in fours. */
const divisor = (index: number) => (index > 128 ? 4 * index - 384 : index)
/** The finest index that keeps a slice under `limit` bits a macroblock. */
function finest(t: Int32Array, limit: number, n: number, full: boolean) {
  let a = 1, b = 224
  while (a < b) { const m = (a + b) >> 1; if (guess(t, divisor(m), n, full) <= limit) b = m; else a = m + 1 }
  return a
}

/** Half floats, as the graphics card gives them, to 16-bit integers, where they lie. Below 0 and above 1 there is nothing in a file. */
let halves: Uint16Array | null = null
export function integers(px: Uint16Array) {
  halves ??= Uint16Array.from({ length: 65536 }, (_, i) => {
    const e = (i >> 10) & 31, m = i & 1023
    return i > 0x7c00 ? 0 : Math.round(65535 * Math.min(1, e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24))
  })
  const t = halves
  for (let i = 0; i < px.length; i++) px[i] = t[px[i]]
}

/**
 * One frame. `rgba` is top row first, 8 or 16 bits a channel, display-encoded BT.709 RGB, with straight alpha.
 * With `half` it is half floats from 0 to 1, which are overwritten with integers.
 */
export function prores(rgba: Uint8Array | Uint16Array, w: number, h: number, o: { profile: Profile; alpha: boolean; fps: number; half?: boolean }): Uint8Array {
  if (o.half) integers(rgba as Uint16Array)
  const full = o.profile === 'ap4h', alpha = full && o.alpha, { matrix, bits } = PROFILES[o.profile], mw = (w + 15) >> 4, mh = (h + 15) >> 4
  // Slices of eight macroblocks, and at the right edge of four, two and one for what is left.
  const starts: number[] = [], widths: number[] = []
  for (let x = 0, n = 8; x < mw; x += n) { while (n > mw - x) n >>= 1; starts.push(x); widths.push(n) }
  const across = widths.length, count = across * mh
  const deep = rgba.BYTES_PER_ELEMENT === 2, k = kit?.w === w && kit.deep === deep ? kit : (kit = make(w, deep)), { waves } = k
  k.factors.set(FACTORS[o.profile])
  let row = -1
  const read = (s: number) => {
    const i = s % across, y = (s / across) | 0
    if (y !== row) bring(k, rgba, h, y * 16)
    row = y
    analyse(k, starts[i] * 16, widths[i], full, alpha)
    return widths[i]
  }

  // A frame may take what the profile usually takes. Black sky leaves most of it over, and then everything is written as finely as can be. If not, look at some slices from all over the picture, and find the limit for one at which the whole just fits: quiet slices stay fine, which keeps gradients smooth, and only the busiest get coarser.
  const budget = bits[mw * mh <= 1620 ? 0 : mw * mh <= 2700 ? 1 : mw * mh <= 6075 ? 2 : 3], looks = Array.from({ length: Math.min(96, Math.ceil(count / 8)) }, (_, i) => {
    const t = new Int32Array(16), n = read(Math.floor((((i + 0.5) * 0.6180339887) % 1) * count))
    tally(waves, n, full, t)
    return { t, n }
  })
  const cost = (limit: number) => { let sum = 0, of = 0; for (const { t, n } of looks) { sum += n * guess(t, divisor(finest(t, limit, n, full)), n, full); of += n } return sum / of }
  let limit = Infinity
  if (cost(limit) > budget) { let a = 0; limit = 20000; for (let i = 0; i < 16; i++) { const m = (a + limit) / 2; if (cost(m) > budget) limit = m; else a = m } }

  out.set([0, 0, 0, 0, 0x69, 0x63, 0x70, 0x66, 0, 148, 0, full ? 1 : 0, 0x67, 0x6c, 0x78, 0x79, w >> 8, w, h >> 8, h, full ? 0xc0 : 0x80, 0x10 | Math.max(0, RATES.findIndex((r) => Math.abs(r - o.fps) < 0.01)), 1, 1, 1, alpha ? 2 : 0, 0, 3])
  out.set(matrix, 28); out.set(matrix, 92)
  out[156] = 64; view.setUint16(161, count); out[163] = 0x30
  const table = 164, head = alpha ? 8 : 6
  at = table + 2 * count
  for (let s = 0; s < count; s++) {
    // More than the worst slice can take.
    if (at + 40000 > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; view = new DataView(out.buffer) }
    const n = read(s), from = at
    let q = 1
    if (limit < Infinity) { tally(waves, n, full, sizes); q = finest(sizes, limit, n, full) }
    out[at] = head << 3; out[at + 1] = q; at += head
    for (let p = 0, m = Math.round(32768 / divisor(q)); p < 3; p++) {
      const start = at, blocks = p && !full ? n * 2 : n * 4
      for (let b = 0; b < blocks; b += 4) k.quantise(WAVES + p * 8192 + b * 256, ROUND + b * 4, m, blocks * 4)
      levels(k.round, blocks); k.round.fill(0, 0, blocks)
      details(k.found, (k.sift(ROUND, FOUND, blocks * 64, 0) - FOUND) >> 2, blocks - 1); flush()
      // The size of the last part is what is left of the slice.
      if (p < 2 || alpha) view.setUint16(from + 2 + p * 2, at - start)
    }
    if (alpha) { opacity(n * 256); flush() }
    view.setUint16(table + 2 * s, at - from)
  }
  view.setUint32(0, at); view.setUint32(157, at - 156)
  return out.slice(0, at)
}
