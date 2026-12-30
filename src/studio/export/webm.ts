/** WebM files, after the Matroska container (RFC 9559) and Google's notes on alpha. */
import { av1c, rate, unmarked } from './mp4.ts'
import type { Sink } from './sink.ts'

type Part = Uint8Array | number[]
function join(parts: Part[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}
/** The lowest `n` bytes of a number, highest first. */
const bytes = (x: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(x / 256 ** (n - 1 - i)) % 256)
const text = (s: string) => Array.from(s, (c) => c.charCodeAt(0))
const float = (x: number) => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x); return new Uint8Array(d.buffer) }
const uint = (x: number) => { let n = 1; while (x >= 256 ** n) n++; return bytes(x, n) }
/** An element: its name, which brings its own length, the size of what is in it, always in eight bytes, and that. */
function el(id: number, ...parts: Part[]) { const body = join(parts); return join([uint(id), [1, ...bytes(body.length, 7)], body]) }

type Block = { track: 1 | 2; t: number; key: boolean; data: Uint8Array; alpha?: Uint8Array }

export class Webm {
  private sink: Sink
  private codec: string
  private codecString: string | undefined
  private at = 0
  /** Where the contents of the segment start: all places in the file are counted from there. */
  private base = 0
  private places: number[] = []
  private info = 0
  private head: ((first: Uint8Array) => Uint8Array[]) | null
  /** What came early, for the pictures and the sound: a file has both in the order of time. */
  private early: [Block[], Block[]] = [[], []]
  private both: boolean
  private cluster: Block[] = []
  private cues: Uint8Array[] = []
  private before = 0
  private end = 0
  private frame: number

  constructor(sink: Sink, video: { codec: 'V_VP9' | 'V_VP8' | 'V_AV1'; w: number; h: number; fps: number; alpha: boolean; /** For AV1, whose decoder settings the file has to repeat. */ codecString?: string }, audio?: { rate: number; channels: number; description: Uint8Array }) {
    const [scale, step] = rate(video.fps)
    this.sink = sink; this.codec = video.codec; this.codecString = video.codecString; this.both = !!audio; this.frame = (step / scale) * 1000
    // Written with the first frame, which AV1 needs to describe itself.
    this.head = (first) => {
      const track = (n: number, kind: number, codec: string, ...more: Uint8Array[]) => el(0xae, el(0xd7, [n]), el(0x73c5, [n]), el(0x9c, [0]), el(0x83, [kind]), el(0x86, text(codec)), ...more)
      const tracks = [track(1, 1, video.codec,
        el(0x23e383, uint(Math.round((step / scale) * 1e9))),
        ...(video.alpha ? [el(0x55ee, [1])] : []),
        ...(video.codec === 'V_AV1' && this.codecString ? [el(0x63a2, av1c(this.codecString, first))] : []),
        // The colours: BT.709 throughout, in the limited range.
        el(0xe0, el(0xb0, uint(video.w)), el(0xba, uint(video.h)), el(0x9a, [2]), ...(video.alpha ? [el(0x53c0, [1])] : []), el(0x55b0, el(0x55b1, [1]), el(0x55b9, [1]), el(0x55ba, [1]), el(0x55bb, [1]))))]
      if (audio) {
        const d = audio.description, skip = d[10] | (d[11] << 8)
        // Opus starts 80 ms before the place looked for, and with silence of its own, which is counted in 48000ths.
        tracks.push(track(2, 2, 'A_OPUS', el(0x63a2, d), el(0x56aa, uint(Math.round((skip / 48000) * 1e9))), el(0x56bb, uint(80e6)), el(0xe1, el(0xb5, float(audio.rate)), el(0x9f, [audio.channels]))))
      }
      return [el(0x1549a966, el(0x2ad7b1, uint(1e6)), el(0x4d80, text('Galactic Atlas')), el(0x5741, text('Galactic Atlas')), el(0x4489, float(0))), el(0x1654ae6b, ...tracks)]
    }
  }

  private put(...parts: Uint8Array[]) { return Promise.all(parts.map((p) => { this.at += p.length; return this.sink.write(p) })) }

  /** Where the parts of the file are. The last place, that of the cues, is only known at the end. */
  private guide() { return el(0x114d9b74, ...[0x1549a966, 0x1654ae6b, 0x1c53bb6b].map((id, i) => el(0x4dbb, el(0x53ab, uint(id)), el(0x53ac, bytes(this.places[i] ?? 0, 8))))) }

  private start(first: Uint8Array) {
    if (!this.head) return
    const [info, tracks] = this.head(first), ebml = el(0x1a45dfa3, el(0x4286, [1]), el(0x42f7, [1]), el(0x42f2, [4]), el(0x42f3, [8]), el(0x4282, text('webm')), el(0x4287, [4]), el(0x4285, [2]))
    this.head = null
    // The segment's size is not known yet: all ones say so.
    void this.put(ebml, join([uint(0x18538067), [1, 255, 255, 255, 255, 255, 255, 255]]))
    this.base = this.at
    const n = this.guide().length
    this.places = [n, n + info.length]
    void this.put(this.guide(), info, tracks)
    // The length of the film is the last thing in there.
    this.info = this.base + n + info.length - 8
  }

  /** `t` in milliseconds. */
  async video(data: Uint8Array, { key, t, alpha }: { key: boolean; t: number; alpha?: Uint8Array }) {
    const strip = this.codec === 'V_AV1' ? unmarked : (d: Uint8Array) => d
    this.early[0].push({ track: 1, t, key, data: strip(data), alpha: alpha && strip(alpha) })
    this.end = Math.max(this.end, t + this.frame)
    await this.sort(false)
  }
  async audio(data: Uint8Array, t: number) { this.early[1].push({ track: 2, t, key: true, data }); await this.sort(false) }

  /** Moves on what can have nothing before it any more. */
  private async sort(all: boolean) {
    const [v, a] = this.early, done: Promise<unknown>[] = []
    let i = 0, j = 0
    while (i < v.length || j < a.length) {
      if (this.both && !all && (i === v.length || j === a.length)) break
      const b = j === a.length || (i < v.length && v[i].t <= a[j].t) ? v[i++] : a[j++], first = this.cluster[0]
      if (first && (b.t - first.t >= 2000 || (b.track === 1 && b.key && b.t - first.t >= 500))) done.push(this.flush())
      this.cluster.push(b)
    }
    v.splice(0, i); a.splice(0, j)
    await Promise.all(done)
  }

  private flush() {
    const from = this.cluster, seek = from.find((b) => b.track === 1 && b.key)
    if (!from.length) return Promise.resolve([])
    this.start((seek ?? from[0]).data)
    // Not before any of them: a block's own time counts from here.
    const start = Math.round(from[0].t)
    if (seek) this.cues.push(el(0xbb, el(0xb3, uint(Math.round(seek.t))), el(0xb7, el(0xf7, [1]), el(0xf1, uint(this.at - this.base)))))
    const blocks = from.map(({ track, t, key, data, alpha }) => {
      const now = Math.round(t), head = [128 | track, ...bytes((now - start + 65536) % 65536, 2)], last = this.before
      if (track === 1) this.before = now
      if (!alpha) return el(0xa3, head, [key ? 128 : 0], data)
      // The second picture, of how opaque the first is, travels as an addition to it. A block that names another is no key frame.
      return el(0xa0, el(0xa1, head, [0], data), el(0x75a1, el(0xa6, el(0xee, [1]), el(0xa5, alpha))), ...(key ? [] : [el(0xfb, bytes((last - now + 65536) % 65536, 2))]))
    })
    this.cluster = []
    return this.put(el(0x1f43b675, el(0xe7, uint(start)), ...blocks))
  }

  async finish() {
    await this.sort(true)
    await this.flush()
    this.start(new Uint8Array(0))
    this.places[2] = this.at - this.base
    if (this.cues.length) await this.put(el(0x1c53bb6b, ...this.cues))
    await this.sink.patch(this.base - 7, Uint8Array.from(bytes(this.at - this.base, 7)))
    await this.sink.patch(this.base, this.guide())
    await this.sink.patch(this.info, float(this.end))
    return this.sink.close()
  }
}
