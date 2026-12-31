/** MP4 and QuickTime MOV files, after ISO 14496-12, -14 and -15 and Apple's QuickTime File Format. */
import type { Sink } from './sink.ts'

export type VideoTrack = {
  codec: 'avc1' | 'hvc1' | 'av01' | 'vp09' | 'apch' | 'apcn' | 'ap4h'
  w: number; h: number
  /** e.g. 30, 23.976, 29.97, 59.94 */
  fps: number
  /** WebCodecs decoderConfig.description: the bytes of avcC, hvcC or av1C. */
  description?: Uint8Array
  /** Tells what vpcC has to say; and av1C, if there is no description. */
  codecString?: string
}
export type AudioTrack = {
  codec: 'mp4a' | 'Opus' | 'sowt'
  rate: number; channels: number
  /** AudioSpecificConfig, or OpusHead. */
  description?: Uint8Array
  /** Sample frames the encoder puts before the sound, which players then skip: 1024 or 2112 with AAC. Opus says it in its description. */
  delay?: number
}

/** Frames a second as a fraction. The odd American rates are 1000/1001 of whole ones, however few digits they are given with. */
export function rate(fps: number): [scale: number, step: number] {
  const n = Math.round(fps)
  if (Number.isInteger(fps)) return [n * 1000, 1000]
  return Math.abs((n * 1000) / 1001 - fps) < 0.01 ? [n * 1000, 1001] : [Math.round(fps * 1000), 1000]
}

/** `av1C` from a codec string and the first frame, which starts with the sequence header it has to hold. */
export function av1c(codec: string, frame: Uint8Array) {
  const [, profile, level, depth, mono = '0', sub = '110'] = codec.split('.'), p = +profile, bits = +depth
  let at = 0, seq = new Uint8Array(0)
  while (at < frame.length && !seq.length) {
    const start = at, kind = (frame[at] >> 3) & 15, sized = frame[at] & 2
    at += frame[at] & 4 ? 2 : 1
    let n = 0
    if (sized) for (let k = 0, more = true; more; k += 7) { n |= (frame[at] & 127) << k; more = frame[at++] > 127 } else n = frame.length - at
    at += n
    if (kind === 1) seq = frame.slice(start, at)
  }
  return Uint8Array.from([0x81, (p << 5) | parseInt(level), (level.endsWith('H') ? 128 : 0) | (bits > 8 ? 64 : 0) | (bits > 10 ? 32 : 0) | (+mono << 4) | (+sub[0] << 3) | (+sub[1] << 2) | +sub[2], 0, ...seq])
}
/** Firefox repeats the first byte of each parameter set in its avcC, which no player can read. The first frame has them right, each after its length. */
export function avcc(told: Uint8Array, frame: Uint8Array) {
  if (told[9] === told[1]) return told
  const sets: Record<number, Uint8Array[]> = { 7: [], 8: [] }
  for (let at = 0; at + 4 < frame.length; ) { const n = new DataView(frame.buffer, frame.byteOffset + at).getUint32(0), nal = frame.slice(at + 4, at + 4 + n); sets[nal[0] & 31]?.push(nal); at += 4 + n }
  const [sps] = sets[7]
  if (!sps || !sets[8].length) return told
  const put = (l: Uint8Array[]) => l.flatMap((x) => [x.length >> 8, x.length & 255, ...x])
  return Uint8Array.from([1, sps[1], sps[2], sps[3], 0xff, 0xe0 | sets[7].length, ...put(sets[7]), sets[8].length, ...put(sets[8]), ...(sps[1] >= 100 ? [0xfd, 0xf8, 0xf8, 0] : [])])
}
/** AV1 encoders mark where each frame starts; in a file, where the frames are apart anyway, that must not be. */
export const unmarked = (d: Uint8Array) => (d[0] === 0x12 && d[1] === 0 ? d.subarray(2) : d)

// ---- Boxes

type Part = Uint8Array | number[] | string
function join(parts: Part[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(typeof p === 'string' ? Uint8Array.from(p, (c) => c.charCodeAt(0)) : p, at); at += p.length }
  return out
}
const list = (v: number[]) => { const d = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => d.setUint32(i * 4, x)); return new Uint8Array(d.buffer) }
const u32 = (...v: number[]) => list(v)
const u16 = (...v: number[]) => v.flatMap((x) => [x >> 8, x])
const u64 = (x: number) => u32(Math.floor(x / 2 ** 32), x)
function box(name: string, ...parts: Part[]) { const body = join(parts); return join([u32(body.length + 8), name, body]) }
/** What repeats is written once, with how often. */
function runs(v: number[]) {
  const out: number[] = []
  for (const x of v) if (out.length && out[out.length - 1] === x) out[out.length - 2]++; else out.push(1, x)
  return join([u32(out.length / 2), list(out)])
}

const NAMES = { avc1: 'H.264', hvc1: 'HEVC', av01: 'AV1', vp09: 'VP9', apch: 'Apple ProRes 422 HQ', apcn: 'Apple ProRes 422', ap4h: 'Apple ProRes 4444' }
const UNITY = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)

/** What a track has written so far. */
class Track {
  sizes: number[] = []
  /** Durations, in the track's own time. */
  steps: number[] = []
  /** Where each chunk starts, and how many samples it holds. */
  chunks: { at: number; n: number }[] = []
}

export class Mp4 {
  private sink: Sink
  private kind: 'mp4' | 'mov'
  private v: VideoTrack | null
  private a: AudioTrack | undefined
  private at = 0
  private body: number
  private pictures = new Track()
  private keys: number[] = []
  private shifts: number[] = []
  private open = false
  private first: Uint8Array | null = null
  private sound = new Track()
  /** Sound that came before the picture it belongs to. */
  private early: { data: Uint8Array; n: number }[] = []
  private heard = 0
  private waiting = 0

  constructor(sink: Sink, kind: 'mp4' | 'mov', video: VideoTrack | null, audio?: AudioTrack) {
    if (kind === 'mp4' && (audio?.codec === 'sowt' || video?.codec.startsWith('ap'))) throw new Error('ProRes and PCM go into a MOV')
    this.sink = sink; this.kind = kind; this.v = video && { ...video }; this.a = audio && { ...audio }
    const c = video?.codec
    void this.put(kind === 'mov' ? box('ftyp', 'qt  ', u32(0x200), 'qt  ') : box('ftyp', 'isom', u32(0x200), 'isomiso2', c === 'avc1' || c === 'av01' ? c : '', 'mp41'))
    this.body = this.at
    // Its size is not known yet, and may need 64 bits.
    void this.put(join([u32(1), 'mdat', u64(16)]))
  }

  private put(d: Uint8Array) { this.at += d.length; return this.sink.write(d) }

  /** Chunks may arrive before the description is known; set it before finish. */
  describe(which: 'video' | 'audio', description: Uint8Array) { const t = which === 'video' ? this.v : this.a; if (t) t.description = description }

  /** In the order of decoding. `shift`: when a frame is shown minus when it is decoded, in frames; needed with B-frames. */
  async video(data: Uint8Array, { key, shift = 0 }: { key: boolean; shift?: number }) {
    const v = this.v!, t = this.pictures, [scale, step] = rate(v.fps)
    if (v.codec === 'av01') data = unmarked(data)
    this.first ??= data.slice(0, 1024)
    if (!this.open) { t.chunks.push({ at: this.at, n: 0 }); this.open = true }
    t.chunks[t.chunks.length - 1].n++
    t.sizes.push(data.length); t.steps.push(step); this.shifts.push(shift)
    if (key) this.keys.push(t.sizes.length)
    const done = [this.put(data)]
    // About half a second of pictures, then the sound that goes with it: so neither is far to seek.
    if (t.chunks[t.chunks.length - 1].n >= v.fps / 2) { this.open = false; if (this.a) done.push(this.play(Math.round((t.sizes.length * step * this.a.rate) / scale))) }
    await Promise.all(done)
  }

  /** `samples`: sample frames in this packet; PCM may come in any length. Sound may come ahead of the picture, and is kept until its turn. */
  async audio(data: Uint8Array, samples: number) {
    this.early.push({ data, n: samples }); this.waiting += samples
    if (!this.v) while (this.waiting >= this.a!.rate / 2) await this.play(this.heard + this.a!.rate / 2)
  }

  /** Writes a chunk of the sound that waits, up to the sample frame `until`. */
  private async play(until: number) {
    const a = this.a!, t = this.sound, chunk = { at: this.at, n: 0 }, done = [], pcm = a.codec === 'sowt' ? a.channels * 2 : 0
    let k = 0
    for (; k < this.early.length && this.heard < until; k++) {
      let { data, n } = this.early[k]
      if (pcm && this.heard + n > until) {
        n = until - this.heard
        this.early[k] = { data: data.subarray(n * pcm), n: this.early[k].n - n }
        data = data.subarray(0, n * pcm); k--
      }
      // Of PCM, every sample frame is a sample of its own; of all else, every packet.
      if (pcm) chunk.n += n; else { chunk.n++; t.sizes.push(data.length); t.steps.push(n) }
      this.heard += n; this.waiting -= n
      done.push(this.put(data))
    }
    this.early.splice(0, k)
    if (chunk.n) t.chunks.push(chunk)
    await Promise.all(done)
  }

  async finish() {
    while (this.waiting > 0) await this.play(this.heard + this.a!.rate / 2)
    const size = this.at - this.body
    await this.sink.patch(this.body + 8, u64(size))
    await this.put(this.moov())
    return this.sink.close()
  }

  // ---- The index

  private moov() {
    const { v, a } = this, scale = v ? rate(v.fps)[0] : a!.rate, tracks: Uint8Array[] = []
    // Seconds since 1904.
    const now = Math.floor(Date.now() / 1000) + 2082844800
    // ponytail: 32-bit durations, enough for 19 hours at 60000 a second; version 1 boxes if a film is ever longer.
    let long = 0

    if (v && this.pictures.sizes.length) {
      const t = this.pictures, step = t.steps[0], most = this.shifts.reduce((a, b) => Math.min(a, b), 0), shifts = this.shifts.map((s) => (s - most) * step)
      // Nothing may be shown before it is decoded. So all is shown later, and the track starts that much further on.
      const start = shifts.reduce((a, s, i) => Math.min(a, s + i * step), Infinity)
      long = t.sizes.length * step
      const stbl = [
        box('stsd', u32(0, 1), this.looks(v)), box('stts', u32(0), runs(t.steps)),
        ...(shifts.some((s) => s) ? [box('ctts', u32(0), runs(shifts))] : []),
        ...(this.keys.length < t.sizes.length ? [box('stss', u32(0, this.keys.length), list(this.keys))] : []),
        ...this.where(t, u32(0, 0, t.sizes.length), list(t.sizes)),
      ]
      tracks.push(this.trak(1, now, long, scale, long, start ? [long, start] : null, 'vide', box('vmhd', u32(1, 0, 0)), stbl, v))
    }
    if (a && this.heard) {
      const t = this.sound, delay = a.delay ?? (a.codec === 'Opus' && a.description ? a.description[10] | (a.description[11] << 8) : 0), pcm = a.codec === 'sowt'
      let shown = Math.round(((this.heard - delay) * scale) / a.rate)
      // Encoders fill up their last packets with silence. What hangs over the picture by no more than that is no sound.
      if (!pcm && long && shown > long && shown - long < (4096 * scale) / a.rate) shown = long
      const cut = delay || shown < Math.round((this.heard * scale) / a.rate) ? [shown, delay] : null
      const stbl = [
        box('stsd', u32(0, 1), this.sounds(a)), box('stts', u32(0), pcm ? u32(1, this.heard, 1) : runs(t.steps)),
        ...(pcm ? this.where(t, u32(0, a.channels * 2, this.heard)) : this.where(t, u32(0, 0, t.sizes.length), list(t.sizes))),
      ]
      tracks.push(this.trak(2, now, shown, a.rate, this.heard, cut, 'soun', box('smhd', u32(0, 0)), stbl))
      long = Math.max(long, shown)
    }
    return box('moov', box('mvhd', u32(0, now, now, scale, long, 0x10000), u16(0x100, 0), u32(0, 0), UNITY, u32(0, 0, 0, 0, 0, 0, 3)), ...tracks)
  }

  /** `long` is in the film's time, `own` in the track's; `cut` how much is shown, and from where in the track on. */
  private trak(id: number, now: number, long: number, scale: number, own: number, cut: number[] | null, kind: 'vide' | 'soun', head: Uint8Array, stbl: Uint8Array[], v?: VideoTrack) {
    const mov = this.kind === 'mov', name = v ? 'Video' : 'Sound', handler = (a: string, b: string, n: string) => box('hdlr', u32(0), mov ? a : u32(0), b, u32(0, 0, 0), ...(mov ? [[n.length], n] : [n, [0]]))
    return box('trak',
      box('tkhd', u32(3, now, now, id, 0, long, 0, 0), u16(0, v ? 0 : 1, v ? 0 : 0x100, 0), UNITY, u32((v?.w ?? 0) * 65536, (v?.h ?? 0) * 65536)),
      ...(cut ? [box('edts', box('elst', u32(0, 1, cut[0], cut[1], 0x10000)))] : []),
      box('mdia',
        // 0x55c4 is "und", no language in particular.
        box('mdhd', u32(0, now, now, scale, own), u16(0x55c4, 0)),
        handler('mhlr', kind, name),
        box('minf', head, ...(mov ? [handler('dhlr', 'url ', 'Data')] : []), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), box('stbl', ...stbl))))
  }

  /** The tables of which samples are in which chunk, how large they are, and where the chunks lie. */
  private where(t: Track, ...sizes: Uint8Array[]) {
    const groups: number[] = []
    t.chunks.forEach(({ n }, i) => { if (!i || n !== t.chunks[i - 1].n) groups.push(i + 1, n, 1) })
    const far = this.at > 0xffffffff
    return [
      box('stsc', u32(0, groups.length / 3), list(groups)), box('stsz', ...sizes),
      box(far ? 'co64' : 'stco', u32(0, t.chunks.length), list(t.chunks.flatMap(({ at }) => (far ? [Math.floor(at / 2 ** 32), at] : [at])))),
    ]
  }

  /** How to read the pictures. */
  private looks(v: VideoTrack) {
    const mov = this.kind === 'mov', pro = v.codec.startsWith('ap'), name = NAMES[v.codec]
    let config: Uint8Array | null = null
    if (v.codec === 'vp09') {
      const [, profile, level, depth, sub = 1, ...colour] = (v.codecString ?? 'vp09.00.41.08').split('.').map(Number), [p = 1, t = 1, m = 1, all = 0] = colour
      config = box('vpcC', u32(1 << 24), [profile, level, (depth << 4) | (sub << 1) | all, p, t, m, 0, 0])
    } else if (!pro) {
      const d = v.description ?? (v.codec === 'av01' && v.codecString ? av1c(v.codecString, this.first!) : null)
      if (!d) throw new Error(`${v.codec} without its description`)
      config = box({ avc1: 'avcC', hvc1: 'hvcC', av01: 'av1C' }[v.codec as 'avc1' | 'hvc1' | 'av01'], d)
    }
    // Editors show an alpha channel only if the depth here is 32. Whether there is one, the frames say.
    const depth = v.codec === 'ap4h' && this.first![25] & 15 ? 32 : 24
    return box(v.codec, u32(0), u16(0, 1, 0, 0), pro ? 'glxy' : u32(0), u32(0, pro ? 1023 : 0), u16(v.w, v.h), u32(0x480000, 0x480000, 0), u16(1), [name.length], name, new Uint8Array(31 - name.length), u16(depth, 0xffff),
      ...(config ? [config] : []),
      // One field a frame: not interlaced.
      ...(mov && pro ? [box('fiel', [1, 0])] : []),
      mov ? box('colr', 'nclc', u16(1, 1, 1)) : box('colr', 'nclx', u16(1, 1, 1), [0]), box('pasp', u32(1, 1)))
  }

  /** How to read the sound. */
  private sounds(a: AudioTrack) {
    const mov = this.kind === 'mov', d = a.description
    if (a.codec !== 'sowt' && !d) throw new Error(`${a.codec} without its description`)
    const entry = (version: number, packed: number, ...more: Uint8Array[]) => box(a.codec, u32(0), u16(0, 1, version, 0), u32(0), u16(a.channels, 16, packed, 0), u32(a.rate * 65536), ...more)
    const layout = mov ? [box('chan', u32(0, a.channels === 1 ? 0x640001 : 0x650002, 0, 0))] : []
    if (a.codec === 'sowt') return entry(0, 0, ...layout)
    if (a.codec === 'Opus') return entry(0, 0, box('dOps', [0, d![9], d![11], d![10], d![15], d![14], d![13], d![12], d![17], d![16]], d!.subarray(18)))
    const bits = Math.round((this.sound.sizes.reduce((n, s) => n + s, 0) * 8 * a.rate) / this.heard), tag = (id: number, ...parts: Part[]) => { const body = join(parts); return join([[id, body.length], body]) }
    const esds = box('esds', u32(0), tag(3, u16(1), [0], tag(4, [0x40, 0x15, 0, 0, 0], u32(bits, bits), tag(5, d!)), tag(6, [2])))
    // QuickTime wants it wrapped once more, and the packet size in a longer header.
    return mov ? entry(1, 0xfffe, u32(1024, 0, 0, 2), box('wave', box('frma', 'mp4a'), box('mp4a', u32(0)), esds, u32(8, 0)), ...layout) : entry(0, 0, esds)
  }
}
