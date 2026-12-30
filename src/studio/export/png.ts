/** PNG pictures. */
import { integers } from './prores.ts'
import { crc } from './zip.ts'

type Pixels = Uint8Array | Uint16Array
const see = (d: Pixels) => new DataView(d.buffer, d.byteOffset, d.byteLength)

/** Row `y` of the picture as the bytes a PNG has: the high one of each number first, and no alpha if there are three channels. Four bytes at a time; what is too much is written over by the next pixel, and after the last there is a zero. */
function bytes(px: DataView, deep: boolean, y: number, w: number, step: number, to: DataView, at: number) {
  if (deep) for (let o = y * w * 8, end = o + w * 8, i = at; o < end; o += 8, i += step) {
    const a = px.getUint32(o, true), b = px.getUint32(o + 4, true)
    to.setUint32(i, ((a & 0xff00ff) << 8) | ((a >>> 8) & 0xff00ff), true); to.setUint32(i + 4, ((b & 0xff00ff) << 8) | ((b >>> 8) & 0xff00ff), true)
  } else for (let o = y * w * 4, end = o + w * 4, i = at; o < end; o += 4, i += step) to.setUint32(i, px.getUint32(o, true), true)
  to.setUint32(at + w * step, 0)
}

// ---- Clean pictures

/** How many bytes go to the browser's own compressor at once: the picture is never held a second time. */
const STRIP = 1 << 20

/** Each row is written as the difference to its left, to the one above, or to the better of the two as Paeth guesses it: whichever leaves the smallest numbers. */
function filter(row: Uint8Array, above: Uint8Array, n: number, step: number, tries: Uint8Array[]) {
  const [left, up, paeth] = tries
  let a = 0, b = 0, p = 0
  for (let i = 0; i < n; i++) {
    const v = row[i], u = above[i]
    let l = 0, lu = 0
    if (i >= step) { l = row[i - step]; lu = above[i - step] }
    // How far the guess, left plus above minus the one between, is from each of the three.
    const x = u - lu, y = l - lu, dl = x < 0 ? -x : x, du = y < 0 ? -y : y, z = x + y, dc = z < 0 ? -z : z
    const l1 = (v - l) & 255, u1 = (v - u) & 255, p1 = (v - (dl <= du && dl <= dc ? l : du <= dc ? u : lu)) & 255
    left[i + 1] = l1; up[i + 1] = u1; paeth[i + 1] = p1
    a += l1 < 128 ? l1 : 256 - l1; b += u1 < 128 ? u1 : 256 - u1; p += p1 < 128 ? p1 : 256 - p1
  }
  return p < a && p < b ? paeth : b < a ? up : left
}

async function clean(px: DataView, deep: boolean, w: number, h: number, step: number) {
  const squeeze = new CompressionStream('deflate'), into = squeeze.writable.getWriter(), squeezed = new Response(squeeze.readable).arrayBuffer(), line = w * step
  const rows = Math.max(1, Math.floor(STRIP / (line + 1))), tries = [1, 2, 4].map((kind) => { const t = new Uint8Array(line + 1); t[0] = kind; return t })
  // With room for the zero at the end.
  let row = new Uint8Array(line + 4), above = new Uint8Array(line + 4)
  for (let y = 0; y < h;) {
    const strip = new Uint8Array(Math.min(rows, h - y) * (line + 1))
    for (let at = 0; at < strip.length; at += line + 1, y++) {
      bytes(px, deep, y, w, step, see(row), 0)
      strip.set(filter(row, above, line, step, tries), at)
      const t = above; above = row; row = t
    }
    await into.write(strip)
  }
  await into.close()
  return [new Uint8Array(await squeezed)]
}

// ---- Noisy pictures

/*
 * The browser's compressor looks far and wide for what was there before, and in film grain that takes a second or more for a frame of 1920 by 1080. This one makes the same kind of stream in a fraction of it, by knowing what it looks at.
 * Bytes get codes by how often they come (Huffman), which is all that helps where every colour has noise of its own. Where the three share it, as in film grain, there are only so many different pixels:
 * there the last place is looked up where the next few came in that order, and only that one, for the nearer it is, the shorter it is to say.
 */

/** How many bytes share one set of codes, and can refer to each other. */
const BLOCK = 1 << 18
/** Lengths from 3 to 258 are written as one of 29 symbols from 257 on, and some bits more to say which of those that share it. */
const LENGTHS = Array.from({ length: 256 }, (_, x) => {
  const more = x < 8 || x === 255 ? 0 : 29 - Math.clz32(x)
  return x === 255 ? { symbol: 285, more, rest: 0 } : { symbol: 257 + 4 * more + (x >> more), more, rest: x & ((1 << more) - 1) }
})

/** How long the code of each symbol should be, by how often it comes, up to `most` bits. There must be two at least. */
function lengths(often: Uint32Array, most: number): Uint8Array {
  // Sorted as numbers, with the symbol in the last digits.
  const used = Float64Array.from(often, (n, symbol) => n * 512 + symbol).filter((x) => x >= 512).sort(), n = used.length
  // The two rarest are put together again and again. What comes of it grows, so two queues are enough: symbols, and pairs.
  const weight = new Float64Array(2 * n - 1), parent = new Uint16Array(2 * n - 1), deep = new Uint8Array(2 * n - 1), out = new Uint8Array(often.length)
  used.forEach((x, i) => { weight[i] = Math.floor(x / 512) })
  let a = 0, b = n, deepest = 0
  for (let k = n; k < 2 * n - 1; k++) for (let two = 0; two < 2; two++) { const x = a < n && (b >= k || weight[a] <= weight[b]) ? a++ : b++; weight[k] += weight[x]; parent[x] = k }
  for (let k = 2 * n - 3; k >= 0; k--) { deep[k] = deep[parent[k]] + 1; if (deep[k] > deepest) deepest = deep[k] }
  // Too long: pretend that the rare ones are not so rare.
  if (deepest > most) return lengths(often.map((x) => (x + 1) >> 1), most)
  used.forEach((x, i) => { out[x % 512] = deep[i] })
  return out
}
/** The codes for these lengths, first bit lowest, above five bits that say how long they are. */
function codes(long: Uint8Array) {
  const out = new Int32Array(long.length)
  let next = 0
  for (let n = 1; n < 16; n++, next <<= 1) long.forEach((l, i) => {
    if (l !== n) return
    let x = 0
    for (let b = 0; b < n; b++) x |= ((next >> b) & 1) << (n - 1 - b)
    out[i] = (x << 5) | n; next++
  })
  return out
}

const HIGH = 0x80808080 | 0
/** Writes the row at `at` of `raw` as differences to: 0 nothing, 1 the left, 2 the row `gap` before, 3 the mean of both, which is best for noise since it adds the least of its own. Four bytes at a time, kept apart by taking care of the highest bit of each. */
function differ(kind: number, raw: DataView, at: number, line: number, step: number, gap: number, to: DataView, o: number) {
  to.setUint8(o++, kind)
  for (let i = at, end = at + line; i < end; i += 4, o += 4) {
    const x = raw.getInt32(i, true), l = kind & 1 ? raw.getInt32(i - step, true) : 0, u = kind & 2 ? raw.getInt32(i - gap, true) : 0
    const y = kind === 3 ? (l & u) + (((l ^ u) >>> 1) & 0x7f7f7f7f) : l | u
    to.setInt32(o, ((x | HIGH) - (y & ~HIGH)) ^ (~(x ^ y) & HIGH), true)
  }
}

/** How many bits `all` things take, if they come this often. */
function cost(often: Uint32Array, all: number) { let sum = 0; for (const n of often) if (n) sum -= n * Math.log2(n / all); return sum }

/** What to repeat, three numbers each: where in the block, how many bytes, and how far back they were. */
type Repeats = Int32Array

/** For 8 bits and noise that differs from colour to colour: finds rows of zeros, four bytes at a time. That four are zero is rare enough for the processor to guess well. */
function zeros(words: Uint32Array, n: number, to: Repeats) {
  const end = n >> 2
  let t = 0
  for (let j = 0; j < end; j++) {
    if (words[j]) continue
    const from = j * 4
    while (j + 1 < end && !words[j + 1]) j++
    // The first stands for itself, for the others to say "that again".
    for (let at = from + 1, left = j * 4 + 4 - at; left > 10; ) { const m = Math.min(left, 258); to[t++] = at; to[t++] = m; to[t++] = 1; at += m; left -= m }
  }
  return t
}

/** For 16 bits: finds the same number three times or more, as it is in grey pixels and in flat areas. */
function echoes(d: DataView, rows: number, line: number, to: Repeats) {
  let t = 0
  for (let r = 0; r < rows; r++) for (let o = r * (line + 1) + 1, end = o + line, last = -1, from = o; o <= end; o += 2) {
    const v = o < end ? d.getUint16(o, true) : -1
    if (v === last) continue
    for (let at = from + 2, left = o - at; left > 3; ) { const m = Math.min(left, 258); to[t++] = at; to[t++] = m; to[t++] = 2; at += m; left -= m }
    last = v; from = o
  }
  return t
}

const seats = new Int32Array(1 << 14), SPREAD = 0x9e3779b1 | 0
/** For 8 bits and noise that all colours share: finds pixels that came before in the same order, `few` at least. `worth` is how many bits a pixel takes if it is not found. */
function matches(d: DataView, rows: number, w: number, step: number, mask: number, few: number, worth: number, to: Repeats) {
  const line = w * step + 1, p = new Int32Array(rows * w), most = Math.floor(258 / step)
  let t = 0, out = 1
  // What a pixel is multiplied by when it leaves the few that are looked up together: their number is carried on from pixel to pixel.
  for (let i = 0; i < few; i++) out = Math.imul(out, SPREAD)
  seats.fill(-1)
  for (let r = 0; r < rows; r++) {
    const start = r * w, end = start + w
    for (let j = start, o = r * line + 1; j < end; j++, o += step) p[j] = d.getInt32(o, true) & mask
    let key = 0, free = start
    for (let i = 0; i < few && i < w; i++) key = Math.imul(key + p[start + i], SPREAD)
    for (let j = start; j + few < end; j++) {
      const seat = (key ^ (key >>> 15)) & 16383, c = seats[seat]
      seats[seat] = j
      key = Math.imul(key + p[j + few] - Math.imul(p[j], out), SPREAD)
      if (j < free || c < 0 || p[c] !== p[j] || p[c + 1] !== p[j + 1]) continue
      const row = (c / w) | 0, far = (j - c) * step + r - row, limit = Math.min(end - j, (row + 1) * w - c, most)
      if (far > 32768) continue
      let n = 2
      while (n < limit && p[c + n] === p[j + n]) n++
      if (n * worth < 40 - Math.clz32(far)) continue
      // Of the pixel before, the last byte is often the same too: how opaque it is.
      const more = step === 4 && j > free && c > row * w && n < most && !((p[c - 1] ^ p[j - 1]) >>> 24) ? 1 : 0
      to[t++] = r * line + 1 + (j - start) * step - more; to[t++] = n * step + more; to[t++] = far
      free = j + n
    }
  }
  return t
}

/** Adler's sum at the end of a zlib stream, going on from `sum`. */
function adler(d: Uint8Array, n: number, sum: number) {
  let a = sum & 0xffff, b = sum >>> 16
  // As many at once as leave both sums below two to the 31st, which is where numbers get slow.
  for (let i = 0; i < n; a %= 65521, b %= 65521) for (const end = Math.min(n, i + 3800); i < end; i++) b += a += d[i]
  return ((b << 16) | a) >>> 0
}

/** Where the next byte goes, and the bits that do not fill one yet, the first at the bottom. */
type Bits = { view: DataView; at: number; word: number; have: number }
/** Up to 24 bits. */
function put(s: Bits, n: number, v: number) {
  s.word |= v << s.have; s.have += n
  s.view.setUint32(s.at, s.word, true); s.at += s.have >> 3; s.word >>>= s.have & 24; s.have &= 7
}
/** Which of 30 symbols a distance less one has, and how many bits more: the lowest ones of it. */
const more = (x: number) => (x < 4 ? 0 : 30 - Math.clz32(x)), symbol = (x: number) => 2 * more(x) + (x >> more(x))

/** The whole block: bytes as they are, two at a time if they fit, and in between what is repeated. `codes` are those of the bytes, and after 256 of the lengths; `places` those of the distances. */
function emit(s: Bits, d: Uint8Array, size: number, repeats: Repeats, found: number, codes: Int32Array, places: Int32Array) {
  const { view } = s
  let { at, word, have } = s
  for (let k = 0, i = 0; ; k += 3) {
    const end = k < found ? repeats[k] : size
    while (i < end) {
      let a = codes[d[i++]], n = a & 31, v = a >> 5
      if (i < end) { const b = codes[d[i]], m = b & 31; if (n + m < 25) { v |= (b >> 5) << n; n += m; i++ } }
      word |= v << have; have += n
      view.setUint32(at, word, true); at += have >> 3; word >>>= have & 24; have &= 7
    }
    if (k >= found) break
    const a = codes[253 + repeats[k + 1]], x = repeats[k + 2] - 1, m = more(x), b = places[symbol(x)], n = b & 31
    word |= (a >> 5) << have; have += a & 31
    view.setUint32(at, word, true); at += have >> 3; word >>>= have & 24; have &= 7
    word |= ((b >> 5) | ((x & ((1 << m) - 1)) << n)) << have; have += n + m
    view.setUint32(at, word, true); at += have >> 3; word >>>= have & 24; have &= 7
    i = end + repeats[k + 1]
  }
  s.at = at; s.word = word; s.have = have
}

function noisy(px: DataView, deep: boolean, w: number, h: number, step: number) {
  const line = w * step, gap = line + 8, rows = Math.min(h, Math.max(1, Math.floor(BLOCK / (line + 1)))), most = rows * (line + 1), mask = step === 3 ? 0xffffff : -1
  // In `raw` each row has zeros to its left, and the first is the last of the block before.
  const raw = new Uint8Array((rows + 1) * gap + 8), from8 = see(raw), d = new Uint8Array((most + 7) & ~3), into = see(d), words = new Uint32Array(d.buffer), repeats = new Int32Array(most), out = new Uint8Array(most * 2 + 1000), parts: Uint8Array[] = []
  const s: Bits = { view: new DataView(out.buffer), at: 0, word: 0, have: 0 }
  let sum = 1
  put(s, 16, 0x0178)
  for (let y = 0; y < h; y += rows) {
    const n = Math.min(rows, h - y), size = n * (line + 1)
    for (let i = 0; i < n; i++) bytes(px, deep, y + i, w, step, from8, (i + 1) * gap + 8)
    // Which way leaves the least, one row in sixteen tells. As single bytes, or, by a rule of thumb from many pictures, with repeated pixels.
    let kind = 0, least = Infinity, few = 0, worth = 0
    for (let k = 0; k < 4; k++) {
      const often = new Uint32Array(256), pixels = new Uint32Array(4096)
      let seen = 0
      for (let i = n >> 1 & 15; i < n; i += 16, seen += w) {
        differ(k, from8, (i + 1) * gap + 8, line, step, gap, into, 0)
        for (let o = 1; o <= line; o++) often[d[o]]++
        if (!deep) for (let o = 1; o <= line; o += step) pixels[Math.imul(into.getInt32(o, true) & mask, SPREAD) >>> 20]++
      }
      const single = cost(often, seen * step) / seen, kinds = cost(pixels, seen) / seen, repeated = !deep ? 1 + 1.2 * kinds : Infinity
      if (Math.min(single, repeated) < least) { least = Math.min(single, repeated); kind = k; worth = single; few = repeated > single ? 0 : kinds < 2.2 ? 5 : kinds > 4.3 && single - kinds > 5 ? 2 : 3 }
    }
    for (let i = 0; i < n; i++) differ(kind, from8, (i + 1) * gap + 8, line, step, gap, into, i * (line + 1))
    raw.copyWithin(0, n * gap, (n + 1) * gap)
    sum = adler(d, size, sum)

    const found = deep ? echoes(into, n, line, repeats) : few ? matches(into, n, w, step, mask, few, worth, repeats) : zeros(words, size, repeats), symbols = new Uint32Array(286), places = new Uint32Array(30)
    let from = 0
    for (let i = 0; i < found; i += 3) {
      for (const end = repeats[i]; from < end; from++) symbols[d[from]]++
      from += repeats[i + 1]
      symbols[LENGTHS[repeats[i + 1] - 3].symbol]++; places[symbol(repeats[i + 2] - 1)]++
    }
    for (; from < size; from++) symbols[d[from]]++
    // 256 ends the block. And two distances there must be.
    symbols[256] = 1; places[0]++; places[1]++
    const long = lengths(symbols, 15), far = lengths(places, 11), code = codes(long)

    // The head of a block: is it the last, how it is made, how many symbols, distances and lengths of lengths there are. Then these, in an order of their own, and with them the lengths.
    const all = [...long, ...far], times = new Uint32Array(19)
    for (const l of all) times[l]++
    const small = lengths(times, 7), short = codes(small), last = y + rows >= h
    put(s, 3, last ? 5 : 4); put(s, 14, 29 | (29 << 5) | (15 << 10))
    for (const l of [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]) put(s, 3, small[l])
    for (const l of all) put(s, short[l] & 31, short[l] >> 5)
    const table = new Int32Array(512)
    table.set(code.subarray(0, 256))
    LENGTHS.forEach(({ symbol, more, rest }, i) => { const c = code[symbol], n = c & 31; table[256 + i] = (((c >> 5) | (rest << n)) << 5) | (n + more) })
    emit(s, d, size, repeats, found, table, codes(far))
    put(s, code[256] & 31, code[256] >> 5)
    if (last) { if (s.have) s.at++; s.view.setUint32(s.at, sum); s.at += 4 }
    parts.push(out.slice(0, s.at)); s.at = 0
  }
  return parts
}

/** Whether this is a picture with noise all over: some rows from top to bottom tell. In a clean one most pixels are just like a neighbour. */
function grainy(px: DataView, deep: boolean, w: number, h: number, step: number) {
  const line = w * step, gap = line + 8, raw = new DataView(new ArrayBuffer(2 * gap + 8)), d = new Uint8Array(line + 4), same = [0, 0], looks = Math.min(h, 24)
  for (let i = 0; i < looks; i++) {
    const y = Math.floor(((i + 0.5) * h) / looks)
    bytes(px, deep, Math.max(0, y - 1), w, step, raw, 8); bytes(px, deep, y, w, step, raw, gap + 8)
    for (const k of [0, 1]) { differ(k + 1, raw, gap + 8, line, step, gap, see(d), 0); for (let i = 1; i <= line; i++) if (!d[i]) same[k]++ }
  }
  return Math.max(...same) < 0.85 * looks * line
}

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

/** 8- or 16-bit RGBA or, if `alpha` is false, RGB. With `half`, half floats from 0 to 1, which are overwritten with integers. */
export async function png(rgba: Pixels, w: number, h: number, alpha: boolean, half = false): Promise<Uint8Array> {
  if (half) integers(rgba as Uint16Array)
  const deep = rgba.BYTES_PER_ELEMENT === 2, step = (alpha ? 4 : 3) * (deep ? 2 : 1), px = see(rgba)
  const parts = grainy(px, deep, w, h, step) ? noisy(px, deep, w, h, step) : await clean(px, deep, w, h, step)

  const head = new Uint8Array(13), v = new DataView(head.buffer)
  v.setUint32(0, w); v.setUint32(4, h); head[8] = deep ? 16 : 8; head[9] = alpha ? 6 : 2
  // The second says that the colours are sRGB, so that nothing guesses.
  const chunks: [string, Uint8Array][] = [['IHDR', head], ['sRGB', new Uint8Array(1)], ...parts.map((d): [string, Uint8Array] => ['IDAT', d]), ['IEND', new Uint8Array(0)]]
  const out = new Uint8Array(8 + chunks.reduce((n, [, d]) => n + 12 + d.length, 0)), o = new DataView(out.buffer)
  out.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])
  let at = 8
  for (const [name, d] of chunks) {
    const id = text(name)
    o.setUint32(at, d.length); out.set(id, at + 4); out.set(d, at + 8); o.setUint32(at + 8 + d.length, crc(d, crc(id)))
    at += 12 + d.length
  }
  return out
}
