/**
 * From a project to a file.
 *
 * Every frame is worked out from its own time, so an export is exact however long it takes, and
 * comes out as smooth on a slow machine as on a fast one. Several steps run side by side: the
 * graphics card draws the next frame while the last is read back, others are being encoded, and
 * finished ones are written. It goes on in a tab that is not in front.
 */
import * as THREE from 'three'
import { cutBetween, takeAt, type Take } from './camera.ts'
import { avcc, Mp4 } from './export/mp4.ts'
import { png } from './export/png.ts'
import { Pool } from './export/pool.ts'
import type { Sink } from './export/sink.ts'
import { Webm } from './export/webm.ts'
import { Zip } from './export/zip.ts'
import { paint } from './gfx/index.ts'
import type { Project } from './model.ts'
import { lay, type Player } from './player.ts'

export const FORMATS = {
  h264: { label: 'MP4, H.264', ext: 'mp4', mime: 'video/mp4', clear: false, tip: 'Plays everywhere. For YouTube, TikTok, Instagram, and any editor.' },
  hevc: { label: 'MP4, H.265', ext: 'mp4', mime: 'video/mp4', clear: false, tip: 'Half the size of H.264 at the same quality. Needs a recent editor.' },
  prores: { label: 'ProRes 422 HQ', ext: 'mov', mime: 'video/quicktime', clear: false, tip: 'For editing and grading: Premiere, Resolve, Final Cut, After Effects, Avid. Large files.' },
  prores4: { label: 'ProRes 4444, see-through', ext: 'mov', mime: 'video/quicktime', clear: true, tip: 'Keeps transparency. To lay over your own footage in any editor.' },
  webm: { label: 'WebM, see-through', ext: 'webm', mime: 'video/webm', clear: true, tip: 'Small, with transparency. For OBS, websites and streaming. For an editor, take ProRes 4444.' },
  png: { label: 'PNG pictures', ext: 'zip', mime: 'application/zip', clear: true, tip: 'One picture a frame, lossless, with transparency. Every program can read it.' },
  wav: { label: 'Sound only, WAV', ext: 'wav', mime: 'audio/wav', clear: false, tip: 'The mix of all sounds.' },
} as const
export type Format = keyof typeof FORMATS
export type Order = {
  as: Format; w: number; h: number; fps: number; from: number; to: number
  /** Moments added up for each frame, and for what part of it the shutter is open. */
  moments: number; shutter: number
  /** Scene and graphics together, or one of them. */
  what: 'all' | 'scene' | 'flat'
  /** Megabits a second, for the formats that take it. */
  rate: number
  sound: boolean
}
export type News = { done: number; of: number; /** Seconds left, once there is something to go by. */ left: number | null; fps: number }

/** Give the page a turn without the wait a timer has, or the stop a hidden tab puts to frames. */
const turns = new MessageChannel(), wakes: (() => void)[] = []
turns.port1.onmessage = () => wakes.shift()?.()
const breathe = () => new Promise<void>((r) => { wakes.push(r); turns.port2.postMessage(0) })
/** A short wait. In a hidden tab timers go off once a second, and nobody should have to watch an export. */
const rest = () => (document.hidden ? breathe() : new Promise<void>((r) => setTimeout(r, 2)))
/** Evenly spread over a pixel, however many are taken: the golden ratio's cousin for two directions. */
const spread = (i: number, n: number): [number, number] => (n === 1 ? [0, 0] : [((i + 0.5) * 0.7548776662) % 1 - 0.5, ((i + 0.5) * 0.569840291) % 1 - 0.5])

/** Draws single frames at any size, off the preview's path. */
export class Shooter {
  readonly clear: boolean
  private flat: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private tex: THREE.CanvasTexture | null = null
  private last: number | null = null
  private rt: THREE.WebGLRenderTarget | null = null
  private packed: THREE.WebGLRenderTarget | null = null

  constructor(private player: Player, private p: Project, readonly w: number, readonly h: number, private moments: number, private open: number, private what: Order['what'], alpha: boolean, readonly deep = false) {
    this.clear = alpha && (what === 'flat' || p.style.back === 'clear')
    const s = player.stage, d = p.scene.dof, max = s.parts.renderer.capabilities.maxTextureSize
    if (w > max || h > max) throw new Error(`This graphics card draws at most ${max} pixels a side.`)
    // Several moments, each a part of a pixel off, smooth the edges by themselves.
    s.size(p.w, p.h, w, h, d !== undefined && (typeof d !== 'number' || d > 0), p.style.back !== 'space', moments >= 5 ? 0 : 4, 0.72)
    if (what !== 'scene') {
      this.flat = document.createElement('canvas'); this.flat.width = w; this.flat.height = h; this.ctx = this.flat.getContext('2d')
      const t = (this.tex = new THREE.CanvasTexture(this.flat)); t.premultiplyAlpha = true; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace
    }
  }

  /** Draw the frame at `t`: on the canvas, or on a target of its own to be read back. */
  frame(t: number, own: boolean): Take {
    const { player, p, moments: n } = this, s = player.stage
    if (this.what === 'flat') s.film.empty()
    else {
      const lens = s.jumping(p, t - this.open / 2, t + this.open / 2), gas = Math.max(0.55, 1.3 / Math.sqrt(n))
      for (let i = 0; i < n; i++) {
        let at = Math.max(0, t + (n > 1 ? ((i + 0.5) / n - 0.5) * this.open : 0))
        // A frame at a cut belongs to one side of it.
        if (at !== t && cutBetween(p, Math.min(at, t), Math.max(at, t))) at = t
        if (lens) s.shoot(p, at, i, n, spread(i, n), gas); else s.expose(p, at, i, n, spread(i, n), gas)
      }
      if (!lens) s.settle(p, t)
    }
    const k = this.what === 'flat' || n > 1 ? s.look(p, t) : takeAt(p, t, s.world)
    if (this.ctx && this.tex) { s.flat(this.ctx, paint, p, k, this.last, this.w / s.W); this.tex.needsUpdate = true }
    this.last = t
    if (own) this.rt ??= new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, type: this.deep ? THREE.HalfFloatType : THREE.UnsignedByteType })
    s.film.develop(this.tex, this.clear, own ? this.rt : null)
    return k
  }
  /** The pixels of the frame just drawn, bottom row first. The next may be drawn before they arrive. */
  read() { return this.fetch(this.rt!, this.deep ? new Uint16Array(this.w * this.h * 4) : new Uint8Array(this.w * this.h * 4)) }
  /** The same for an encoder: makes a frame of the colours, or of how opaque they are. Handed a canvas, each browser picks a range of its own. */
  async planes(): Promise<(x: VideoFrameInit, veil?: boolean) => VideoFrame> {
    const { w, h } = this, line = Math.ceil(w / 8) * 8, stride = line * (this.clear ? 2 : 1), rows = h + Math.ceil(h / 2)
    this.packed ??= new THREE.WebGLRenderTarget(stride / 4, rows, { depthBuffer: false })
    this.player.stage.film.pack(this.rt!, this.packed, line)
    // A plane may not end past the last byte, not even with what it leaves out.
    const px = await this.fetch(this.packed, new Uint8Array(stride * rows + line))
    return (x, veil = false) => {
      const at = veil ? line : 0
      return new VideoFrame(px, { ...x, timestamp: x.timestamp!, format: 'NV12', codedWidth: w, codedHeight: h, layout: [{ offset: at, stride }, { offset: stride * h + at, stride }], colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } })
    }
  }
  private async fetch<T extends Uint8Array | Uint16Array>(from: THREE.WebGLRenderTarget, px: T): Promise<T> {
    const r = this.player.stage.parts.renderer, gl = r.getContext() as WebGL2RenderingContext, b = gl.createBuffer()
    r.setRenderTarget(from)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, px.byteLength, gl.STREAM_READ)
    gl.readPixels(0, 0, from.width, from.height, gl.RGBA, px instanceof Uint16Array ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, 0)
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); r.setRenderTarget(null)
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    if (!done) throw new Error('The graphics card stopped. Reload the page and try again.')
    try {
      for (let s; (s = gl.clientWaitSync(done, 0, 0)) !== gl.ALREADY_SIGNALED && s !== gl.CONDITION_SATISFIED; ) { if (s === gl.WAIT_FAILED) throw new Error('The graphics card stopped. Reload the page and try again.'); await rest() }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
    } finally { gl.deleteSync(done); gl.deleteBuffer(b) }
    return px
  }
  /** The frame just drawn, for whoever is watching. */
  show() { this.player.stage.film.show(this.rt!) }
  get canvas() { return this.player.stage.parts.canvas }
  dispose() { this.tex?.dispose(); this.rt?.dispose(); this.packed?.dispose() }
}

// -- one picture ------------------------------------------------------------------------------

export type Still = { as: 'png' | 'jpeg' | 'webp'; w: number; h: number; what: Order['what'] }
export async function still(player: Player, p: Project, t: number, o: Still): Promise<Blob> {
  await player.stocked(p)
  player.busy = true
  const s = new Shooter(player, p, o.w, o.h, 16, 0, o.what, o.as !== 'jpeg')
  try {
    if (!s.clear) { s.frame(t, false); return await new Promise((ok, no) => s.canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture is too large for this browser.'))), `image/${o.as}`, 0.95)) }
    s.frame(t, true)
    const px = (await s.read()) as Uint8Array, row = o.w * 4, up = new Uint8Array(px.length)
    for (let y = 0; y < o.h; y++) up.set(px.subarray(y * row, (y + 1) * row), (o.h - 1 - y) * row)
    if (o.as === 'png') return new Blob([(await png(up, o.w, o.h, true)) as BlobPart], { type: 'image/png' })
    const c = document.createElement('canvas'); c.width = o.w; c.height = o.h; c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(up.buffer as ArrayBuffer), o.w, o.h), 0, 0)
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture is too large for this browser.'))), `image/${o.as}`, 0.95))
  } finally { s.dispose(); player.busy = false; player.redraw() }
}

// -- encoders -----------------------------------------------------------------------------------

/** The lowest level that allows this size and speed, as each codec names it. */
function codecs(as: Format, w: number, h: number, fps: number): string[] {
  const mb = Math.ceil(w / 16) * Math.ceil(h / 16), px = w * h
  if (as === 'h264') { const l = [[3600, 108000, '1f'], [8192, 245760, '28'], [8704, 522240, '2a'], [22080, 589824, '32'], [36864, 983040, '33'], [36864, 2073600, '34'], [139264, 16711680, '3e']] as const, k = l.find(([a, b]) => mb <= a && mb * fps <= b)?.[2] ?? '3e'; return [`avc1.6400${k}`, `avc1.4d00${k}`, `avc1.4200${k}`] }
  if (as === 'hevc') { const l = [[2228224, 66846720, 120], [2228224, 133693440, 123], [8912896, 267386880, 150], [8912896, 534773760, 153], [35651584, 1069547520, 180], [35651584, 4278190080, 186]] as const, k = l.find(([a, b]) => px <= a && px * fps <= b)?.[2] ?? 186; return [`hvc1.1.6.L${k}.B0`] }
  const l = [[2228224, 83558400, 40], [2228224, 160432128, 41], [8912896, 311951360, 50], [8912896, 588251136, 51], [35651584, 1176502272, 60]] as const, k = l.find(([a, b]) => px <= a && px * fps <= b)?.[2] ?? 61
  return [`vp09.00.${k}.08`]
}
const setup = (codec: string, o: Pick<Order, 'as' | 'w' | 'h' | 'fps' | 'rate'>): VideoEncoderConfig => ({ codec, width: o.w, height: o.h, framerate: o.fps, bitrate: Math.round(o.rate * 1e6), bitrateMode: 'variable', latencyMode: 'quality', ...(o.as === 'h264' ? { avc: { format: 'avc' as const } } : o.as === 'hevc' ? { hevc: { format: 'hevc' as const } } : {}) })
/** A way this browser can encode it, or null. ProRes and PNG need none. */
export async function able(o: Pick<Order, 'as' | 'w' | 'h' | 'fps' | 'rate'>): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null
  for (const c of codecs(o.as, o.w, o.h, o.fps)) { const s = await VideoEncoder.isConfigSupported(setup(c, o)).catch(() => null); if (s?.supported) return setup(c, o) }
  return null
}
/** What looks good: more for more pixels and more frames, but not in proportion. */
export const goodRate = (w: number, h: number, fps: number, as: Format) => Math.round(((w * h) / 2073600) ** 0.8 * (fps / 30) ** 0.7 * (as === 'h264' ? 20 : 11) * 2) / 2

class Coder {
  private enc: VideoEncoder
  private failed: Error | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private n = 0
  constructor(cfg: VideoEncoderConfig, private fps: number, out: (d: Uint8Array, key: boolean, us: number, meta?: EncodedVideoChunkMetadata) => Promise<void>) {
    this.enc = new VideoEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); this.chain = this.chain.then(() => out(d, c.type === 'key', c.timestamp, m)); this.chain.catch((e) => { this.failed ??= e }) }, error: (e) => { this.failed = e } })
    this.enc.configure(cfg)
  }
  async put(make: (o: VideoFrameInit) => VideoFrame) {
    if (this.failed) throw this.failed
    const us = 1e6 / this.fps, i = this.n++, f = make({ timestamp: Math.round(i * us), duration: Math.round((i + 1) * us) - Math.round(i * us) })
    // A whole picture every two seconds: editors can jump there at once.
    this.enc.encode(f, { keyFrame: i % Math.max(1, Math.round(this.fps * 2)) === 0 }); f.close()
    while (this.enc.encodeQueueSize > 5) { await new Promise((r) => this.enc.addEventListener('dequeue', r, { once: true })); if (this.failed) throw this.failed }
  }
  async end() { await this.enc.flush(); await this.chain; if (this.failed) throw this.failed; this.enc.close() }
  drop() { if (this.enc.state !== 'closed') this.enc.close() }
}

// -- sound ---------------------------------------------------------------------------------------

const HZ = 48000
async function mix(player: Player, p: Project, from: number, to: number): Promise<AudioBuffer | null> {
  if (!p.sounds.some((s) => !s.off && s.end > from && s.start < to)) return null
  const a = new OfflineAudioContext(2, Math.max(1, Math.ceil((to - from) * HZ)), HZ)
  lay(a, a.destination, p, player.waves, from, 0)
  return a.startRendering()
}
function pcm(b: AudioBuffer) { const l = b.getChannelData(0), r = b.getChannelData(1), o = new Int16Array(b.length * 2); for (let i = 0; i < b.length; i++) { o[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767 } return new Uint8Array(o.buffer) }
/** How many bits a second of AAC this browser makes: Windows no more than 192000, Firefox none at all. */
export const aac = async () => { if (typeof AudioEncoder !== 'undefined') for (const bitrate of [256000, 192000]) if ((await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: HZ, numberOfChannels: 2, bitrate }).catch(() => null))?.supported) return bitrate; return 0 }
type Packets = { codec: 'mp4a' | 'Opus' | 'sowt'; list: { d: Uint8Array; n: number }[]; description?: Uint8Array; delay: number }
async function pack(b: AudioBuffer, webm: boolean): Promise<Packets | null> {
  if (webm && typeof AudioEncoder === 'undefined') return null
  const bitrate = webm ? 256000 : await aac(), codec = webm ? 'opus' : 'mp4a.40.2', cfg = { codec, sampleRate: HZ, numberOfChannels: 2, bitrate }
  // Never Opus in an MP4: many editors stay silent with it. Without AAC the sound goes in as it is, and the file is a MOV.
  if (!bitrate) { const d = pcm(b), list: Packets['list'] = []; for (let i = 0; i < d.length; i += 8192) { const x = d.subarray(i, i + 8192); list.push({ d: x, n: x.length / 4 }) } return { codec: 'sowt', list, delay: 0 } }
  const run = async (src: AudioBuffer) => {
    const list: Packets['list'] = []; let description: Uint8Array | undefined, bad: Error | null = null
    const enc = new AudioEncoder({ output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); list.push({ d, n: Math.round(((c.duration ?? 0) * HZ) / 1e6) || (codec === 'opus' ? 960 : 1024) }); const x = m?.decoderConfig?.description; if (x && !description) description = new Uint8Array(ArrayBuffer.isView(x) ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : (x as ArrayBuffer).slice(0)) }, error: (e) => { bad = e } })
    enc.configure(cfg)
    const N = 9600, flat = new Float32Array(N * 2)
    for (let i = 0; i < src.length; i += N) { const n = Math.min(N, src.length - i); flat.fill(0); flat.set(src.getChannelData(0).subarray(i, i + n), 0); flat.set(src.getChannelData(1).subarray(i, i + n), n); enc.encode(new AudioData({ format: 'f32-planar', sampleRate: HZ, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / HZ) * 1e6), data: flat.subarray(0, n * 2) })) }
    await enc.flush(); enc.close()
    if (bad) throw bad
    return { list, description }
  }
  const { list, description } = await run(b)
  return { codec: webm ? 'Opus' : 'mp4a', list, description, delay: webm ? 312 : await lateness(run) }
}
/** AAC starts with some silence of the encoder's own, and each encoder has its own length. A click sent through and found again tells how long it is. */
async function lateness(run: (b: AudioBuffer) => Promise<{ list: Packets['list']; description?: Uint8Array }>): Promise<number> {
  try {
    const at = 12000, b = new AudioBuffer({ length: 24000, numberOfChannels: 2, sampleRate: HZ }); b.getChannelData(0)[at] = 1; b.getChannelData(1)[at] = 1
    const { list, description } = await run(b); let n = 0, best = 0, where = at
    const dec = new AudioDecoder({ output: (a) => { const x = new Float32Array(a.numberOfFrames); a.copyTo(x, { planeIndex: 0, format: 'f32-planar' }); x.forEach((v, i) => { if (Math.abs(v) > best) { best = Math.abs(v); where = n + i } }); n += a.numberOfFrames; a.close() }, error: () => {} })
    dec.configure({ codec: 'mp4a.40.2', sampleRate: HZ, numberOfChannels: 2, description })
    list.forEach((c, i) => dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: i * 21333, data: c.d as BufferSource })))
    await dec.flush(); dec.close()
    return best > 0.02 && where >= at && where - at < 6000 ? where - at : 1024
  } catch { return 1024 }
}
function wav(b: AudioBuffer) { const d = pcm(b), h = new DataView(new ArrayBuffer(44)), s = (at: number, t: string) => [...t].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0))); s(0, 'RIFF'); h.setUint32(4, 36 + d.length, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true); h.setUint32(24, HZ, true); h.setUint32(28, HZ * 4, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true); s(36, 'data'); h.setUint32(40, d.length, true); return [new Uint8Array(h.buffer), d] }

// -- a film -----------------------------------------------------------------------------------------

/** Where single pictures go when a folder was chosen. */
export type Folder = { file(name: string, data: Uint8Array): Promise<void>; close(): Promise<null>; abort(): Promise<void> }
type Writer = { frame: () => Promise<void>; end: () => Promise<Blob | null>; drop: () => void }

/** Make the file. Resolves with it, or with null if it went straight to disk. `name`: for the pictures of a sequence. */
export async function render(player: Player, p: Project, o: Order, to: Sink | Folder, name: string, tell: (n: News) => void, signal: AbortSignal): Promise<Blob | null> {
  const total = Math.max(1, Math.round((o.to - o.from) * o.fps)), dir = 'file' in to ? to : null, sink = 'write' in to ? to : null, clear = FORMATS[o.as].clear
  await player.stocked(p)
  const sound = o.sound || o.as === 'wav' ? await mix(player, p, o.from, o.to) : null
  if (o.as === 'wav') { if (!sound) throw new Error('There is no sound in this part of the project.'); for (const x of wav(sound)) await sink!.write(x); return sink!.close() }

  player.busy = true
  const deep = o.as === 'prores' || o.as === 'prores4', s = new Shooter(player, p, o.w, o.h, o.moments, o.shutter / o.fps, o.what, clear, o.as !== 'png'), pool = deep || o.as === 'png' ? new Pool() : null
  let w: Writer | null = null, written = 0
  try {
    if (pool) {
      // Read, encoded and written in order, several on the way at once.
      let reads: Promise<unknown> = Promise.resolve(), writes: Promise<unknown> = Promise.resolve(), bad: unknown = null, out = 0
      const alpha = s.clear, zip = o.as === 'png' && sink ? new Zip(sink) : null
      const mov = deep && sink ? new Mp4(sink, 'mov', { codec: o.as === 'prores' ? 'apch' : 'ap4h', w: o.w, h: o.h, fps: o.fps }, sound ? { codec: 'sowt', rate: HZ, channels: 2 } : undefined) : null, wave = sound && pcm(sound)
      const put = async (i: number, d: Uint8Array) => {
        if (mov) { await mov.video(d, { key: true }); if (wave) { const a = Math.round((i / o.fps) * HZ), b = i === total - 1 ? wave.length / 4 : Math.min(wave.length / 4, Math.round(((i + 1) / o.fps) * HZ)); if (b > a) await mov.audio(wave.subarray(a * 4, b * 4), b - a) } }
        else { const n = `${name}_${String(i + 1).padStart(Math.max(4, String(total).length), '0')}.png`; await (dir ? dir.file(n, d) : zip!.file(n, d)) }
        written++; out--
      }
      const room = Math.max(4, Math.min(10, navigator.hardwareConcurrency))
      w = {
        frame: async () => {
          const i = started, px = s.read()
          px.catch(() => {}); out++
          reads = reads.then(() => px).then((pixels) => { const job = pool.run({ kind: mov ? 'prores' : 'png', pixels, w: o.w, h: o.h, alpha, profile: o.as === 'prores' ? 'apch' : 'ap4h', fps: o.fps, flip: true, half: deep }); job.catch(() => {}); writes = writes.then(() => job).then((d) => put(i, d)); writes.catch((e) => { bad ??= e }) })
          reads.catch((e) => { bad ??= e })
          while (out >= room && !bad && !signal.aborted) await rest()
          if (bad) throw bad
        },
        end: async () => { await reads; await writes; if (bad) throw bad; return mov ? mov.finish() : zip ? zip.finish() : dir!.close() }, drop: () => {},
      }
    } else {
      const cfg = await able(o)
      if (!cfg) throw new Error(`This browser cannot make ${FORMATS[o.as].label} at this size. ProRes or PNG pictures always work.`)
      const packets = sound && (await pack(sound, o.as === 'webm')); let ai = 0, at = 0
      // Frames come back from the graphics card a little later. They go on in order, four on the way at most.
      let way: Promise<unknown> = Promise.resolve(), out = 0, bad: unknown = null
      const send = async (put: (make: Awaited<ReturnType<Shooter['planes']>>) => Promise<unknown>) => {
        const planes = s.planes()
        planes.catch(() => {}); out++
        way = way.then(() => planes).then(put).then(() => { out-- }); way.catch((e) => { bad ??= e })
        while (out >= 4 && !bad && !signal.aborted) await rest()
        if (bad) throw bad
      }
      if (o.as === 'webm') {
        const alpha = s.clear, file = new Webm(sink!, { codec: 'V_VP9', w: o.w, h: o.h, fps: o.fps, alpha }, packets ? { rate: HZ, channels: 2, description: packets.description! } : undefined)
        // The see-through part is a second film in greys, and both have to be in before a frame is written.
        const half: (Uint8Array | null)[] = [], pairs = new Map<number, { d: Uint8Array; key: boolean }>()
        let turn: Promise<unknown> = Promise.resolve()
        const flush = (i: number) => { const c = pairs.get(i), a = alpha ? half[i] : null; if (!c || (alpha && !a)) return Promise.resolve(); pairs.delete(i); half[i] = null; return (turn = turn.then(async () => { const t = (i * 1000) / o.fps; while (packets && ai < packets.list.length && at / HZ <= t / 1000 + 0.02) { const x = packets.list[ai++]; await file.audio(x.d, (at / HZ) * 1000); at += x.n } await file.video(c.d, { key: c.key, t, alpha: a ?? undefined }); written++ })) }
        const index = (us: number) => Math.round((us * o.fps) / 1e6)
        const colour = new Coder(cfg, o.fps, (d, key, us) => { pairs.set(index(us), { d, key }); return flush(index(us)) as Promise<void> }), veil = alpha ? new Coder({ ...cfg, bitrate: cfg.bitrate! / 3 }, o.fps, (d, _k, us) => { half[index(us)] = d; return flush(index(us)) as Promise<void> }) : null
        w = {
          frame: () => send(async (make) => { await colour.put(make); await veil?.put((x) => make(x, true)) }),
          end: async () => { await way; await colour.end(); await veil?.end(); await turn; while (packets && ai < packets.list.length) { const x = packets.list[ai++]; await file.audio(x.d, (at / HZ) * 1000); at += x.n } return file.finish() }, drop: () => { colour.drop(); veil?.drop() },
        }
      } else {
        const file = new Mp4(sink!, packets?.codec === 'sowt' ? 'mov' : 'mp4', { codec: o.as === 'hevc' ? 'hvc1' : 'avc1', w: o.w, h: o.h, fps: o.fps }, packets ? { codec: packets.codec, rate: HZ, channels: 2, description: packets.description, delay: packets.delay } : undefined)
        const enc = new Coder(cfg, o.fps, async (d, key, us, m) => {
          const x = m?.decoderConfig?.description
          if (x) { const told = new Uint8Array(ArrayBuffer.isView(x) ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : (x as ArrayBuffer)); file.describe('video', o.as === 'h264' ? avcc(told, d) : told) }
          while (packets && ai < packets.list.length && at / HZ <= us / 1e6 + 0.02) { const y = packets.list[ai++]; at += y.n; await file.audio(y.d, y.n) }
          await file.video(d, { key, shift: Math.round((us * o.fps) / 1e6) - written }); written++
        })
        w = { frame: () => send((make) => enc.put(make)), end: async () => { await way; await enc.end(); while (packets && ai < packets.list.length) { const y = packets.list[ai++]; await file.audio(y.d, y.n) } return file.finish() }, drop: () => enc.drop() }
      }
    }

    const began = performance.now()
    let started = 0, told = 0
    for (; started < total; started++) {
      if (signal.aborted) throw new DOMException('stopped', 'AbortError')
      s.frame(o.from + started / o.fps, true)
      await w.frame()
      const now = performance.now()
      if (now - told > 120) { told = now; if (!document.hidden) s.show(); const fps = ((started + 1) * 1000) / (now - began); tell({ done: started + 1, of: total, fps, left: started > 5 ? (total - started - 1) / fps : null }) }
      await breathe()
    }
    tell({ done: total, of: total, fps: (total * 1000) / (performance.now() - began), left: 0 })
    return await w.end()
  } catch (e) { w?.drop(); await to.abort().catch(() => {}); throw e } finally { pool?.close(); s.dispose(); player.busy = false; player.redraw() }
}
