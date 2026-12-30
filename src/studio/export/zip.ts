/** ZIP archives, stored without compression: what goes in is compressed already. */
import type { Sink } from './sink.ts'

/** For eight bytes at a time, which is several times as fast as one by one. */
const T = new Uint32Array(8 * 256)
for (let i = 0; i < 2048; i++) {
  let c = i < 256 ? i : T[i - 256]
  if (i < 256) for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  else c = T[c & 255] ^ (c >>> 8)
  T[i] = c
}
/** CRC-32, going on from `c`, the one of what came before. */
export function crc(d: Uint8Array, c = 0) {
  c = ~c
  let i = 0
  for (const end = d.length - 7; i < end; i += 8) {
    c ^= d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)
    c = T[1792 + (c & 255)] ^ T[1536 + ((c >>> 8) & 255)] ^ T[1280 + ((c >>> 16) & 255)] ^ T[1024 + (c >>> 24)] ^ T[768 + d[i + 4]] ^ T[512 + d[i + 5]] ^ T[256 + d[i + 6]] ^ T[d[i + 7]]
  }
  for (; i < d.length; i++) c = T[(c ^ d[i]) & 255] ^ (c >>> 8)
  return ~c >>> 0
}

/** Numbers of two, four or eight bytes, lowest byte first. */
function pack(...fields: [size: 2 | 4 | 8, value: number][]) {
  const v = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)))
  let at = 0
  for (const [size, x] of fields) {
    if (size === 2) v.setUint16(at, x, true)
    else { v.setUint32(at, x, true); if (size === 8) v.setUint32(at + 4, x / 2 ** 32, true) }
    at += size
  }
  return new Uint8Array(v.buffer)
}

const MOST = 0xffffffff

export class Zip {
  private sink: Sink
  private at = 0
  private count = 0
  /** The directory, which comes last. */
  private list: Uint8Array[] = []
  constructor(sink: Sink) { this.sink = sink }

  private put(parts: Uint8Array[]) { return Promise.all(parts.map((p) => { this.at += p.length; return this.sink.write(p) })) }

  async file(name: string, data: Uint8Array) {
    const id = new TextEncoder().encode(name), now = new Date(), at = this.at, far = at >= MOST
    const same: [2 | 4, number][] = [
      // Bit 11: the name is UTF-8.
      [2, 0x800], [2, 0], [2, (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)], [2, ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()],
      [4, crc(data)], [4, data.length], [4, data.length], [2, id.length],
    ]
    this.count++
    this.list.push(pack([4, 0x02014b50], [2, 45], [2, far ? 45 : 20], ...same, [2, far ? 12 : 0], [2, 0], [2, 0], [2, 0], [4, 0], [4, far ? MOST : at]), id)
    if (far) this.list.push(pack([2, 1], [2, 8], [8, at]))
    await this.put([pack([4, 0x04034b50], [2, 20], ...same, [2, 0]), id, data])
  }

  async finish() {
    const start = this.at, n = this.count
    const done = this.put(this.list), end = this.at, size = end - start
    if (n >= 0xffff || end >= MOST) await this.put([pack([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, n], [8, n], [8, size], [8, start]), pack([4, 0x07064b50], [4, 0], [8, end], [4, 1])])
    await this.put([pack([4, 0x06054b50], [2, 0], [2, 0], [2, Math.min(n, 0xffff)], [2, Math.min(n, 0xffff)], [4, Math.min(size, MOST)], [4, Math.min(start, MOST)], [2, 0])])
    await done
    return this.sink.close()
  }
}
