/**
 * What is on the studio's screen: the frame at the playhead, playing or still.
 *
 * Nothing is drawn unless something changed. While playing, time comes from the sound card if
 * there is sound, so picture and voice cannot drift apart; if the machine cannot keep up, the
 * picture gets coarser before it gets slower. Exports never do.
 */
import type { Galaxy } from '../galaxy/scene.ts'
import type { Take } from './camera.ts'
import type { Box, Pic } from './gfx/types.ts'
import { fontsOf, paint, picturesOf } from './gfx/index.ts'
import { num, type Pose, type Project } from './model.ts'
import { asset, isOwn } from './shelf.ts'
import { Stage, type World } from './stage.ts'
import { store } from './store.ts'

export class Player {
  readonly stage: Stage
  t = 0
  playing = false
  loop = true
  /** Loop only between these, if set. */
  part: [number, number] | null = null
  /** Share of the screen's own resolution, and whether it may drop while playing. */
  quality: 'auto' | 1 | 0.5 = 'auto'
  /** The camera while it is held by hand and not (yet) part of the project. */
  free: Pose | null = null
  /** The last frame drawn: its camera, and where each layer ended up in it. */
  take: Take | null = null
  boxes = new Map<string, Box>()
  /** Set while an export has the engine. Its frames come with their own flat layers, so the preview's are wiped. */
  get busy() { return this.lent }
  set busy(v: boolean) { this.lent = v; if (v && this.ctx) { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height) } }
  private lent = false
  /** Milliseconds between frames, smoothed, while playing. */
  pace = 0

  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null
  private box = { w: 0, h: 0 }
  private dirty = true
  private last: number | null = null
  private scale = 1
  private before = 0
  private settle = 0
  private from = { t: 0, at: 0 }
  private seen: Project | null = null
  private stop: () => void
  private ticks = new Set<() => void>()
  private states = new Set<() => void>()
  private pictures = new Map<string, Pic | null>()
  private faces = new Set<string>()
  private restock = 0
  // Sound
  private audio: AudioContext | null = null
  private sounds = new Map<string, Promise<AudioBuffer | null>>()
  readonly waves = new Map<string, AudioBuffer>()
  private voices: AudioScheduledSourceNode[] = []

  constructor(galaxy: Galaxy, world: World) {
    this.stage = new Stage(galaxy, world, (now) => this.frame(now), (src) => this.picture(src))
    this.stop = store.listen(() => { if (store.project !== this.seen) this.changed() })
    this.changed()
  }

  /** Called after every frame drawn: for what follows the playhead without going through React. */
  onFrame(f: () => void) { this.ticks.add(f); f(); return () => { this.ticks.delete(f) } }
  /** Called when playing starts or stops. */
  onState = (f: () => void) => { this.states.add(f); return () => { this.states.delete(f) } }
  private tell() { for (const f of this.states) f() }

  private changed() {
    const p = store.project
    if (this.seen && p.id !== this.seen.id) { this.stage.forget(); this.free = null; this.t = 0 }
    if (this.playing && p.sounds !== this.seen?.sounds) this.schedule(p)
    this.seen = p; this.dirty = true
    if (this.t > p.dur) this.t = p.dur
    for (const s of p.sounds) this.sound(s.src)
    for (const f of fontsOf(p)) if (!this.faces.has(f)) { this.faces.add(f); void this.face(f).then(() => { this.dirty = true }) }
    for (const s of picturesOf(p)) this.picture(s)
    void this.colour(p)
  }

  // -- things a project brings along ------------------------------------------------------

  private brought = new Map<string, Promise<void>>()
  /** Load a font, given as for document.fonts. One the user brought has to be made known to the page first. */
  private async face(f: string) {
    const own = /own:[^"']+/.exec(f)?.[0]
    try {
      if (own) { let b = this.brought.get(own); if (!b) this.brought.set(own, (b = asset(own.split(':')[1]).then(async (file) => { if (!file) return; const x = new FontFace(own, await file.arrayBuffer()); await x.load(); document.fonts.add(x) }))); await b }
      await document.fonts.load(f)
    } catch { /* drawn in the next best font */ }
  }

  private picture(src: string): Pic | null {
    const has = this.pictures.get(src)
    if (has !== undefined) return has
    this.pictures.set(src, null)
    const put = async () => {
      const im = new Image()
      if (isOwn(src)) { const b = await asset(src); if (!b) return; im.src = URL.createObjectURL(b) } else im.src = `${import.meta.env.BASE_URL}img/${src}`
      await im.decode()
      // A drawing without a size of its own is given one worth exporting.
      this.pictures.set(src, { image: im, w: im.naturalWidth || 1024, h: im.naturalHeight || 1024 }); this.dirty = true
    }
    put().catch(() => {})
    return null
  }
  /** Settles once every font, picture and sound of the project is in. */
  async stocked(p: Project) {
    const until = performance.now() + 15000
    await Promise.all([this.colour(p), ...fontsOf(p).map((f) => this.face(f)), ...p.sounds.map((s) => this.sound(s.src))])
    const wait = async (ok: () => boolean) => { while (!ok() && performance.now() < until) await new Promise((r) => setTimeout(r, 60)) }
    const ships = p.layers.filter((l) => l.type === 'event' && !l.off).flatMap((l) => (l.p.of === 'fly' ? [String(l.p.ship ?? 'venator')] : l.p.of === 'fleet' || l.p.of === 'battle' ? ['venator', 'munificent'] : ['purrgil']))
    await wait(() => picturesOf(p).every((s) => { this.picture(s); return !!this.pictures.get(s) }))
    await wait(() => ships.every((s) => this.stage.parts.life.has(s)))
  }

  private table: string | null = null
  private graded: Promise<void> = Promise.resolve()
  private colour(p: Project) {
    if (p.style.lut === this.table) return this.graded
    this.table = p.style.lut
    if (!this.table) { this.stage.film.grade(null); return (this.graded = Promise.resolve()) }
    return (this.graded = asset(this.table).then(async (b) => { if (b && this.table === p.style.lut) { this.stage.film.grade(cube(await b.text())); this.dirty = true } }).catch((e) => console.warn('the LUT could not be read', e)))
  }

  // -- the screen ------------------------------------------------------------------------

  attach(canvas: HTMLCanvasElement) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.dirty = true }
  /** The size of the picture on the page, CSS px. */
  fit(w: number, h: number) { if (w === this.box.w && h === this.box.h) return; this.box = { w, h }; this.dirty = true }
  redraw() { this.dirty = true }
  /** The flat layers of the frame on the screen. */
  get flat() { return this.canvas }
  /** Draw the frame at the playhead at once: a canvas can only be read in the same turn it was drawn in. */
  now() { if (this.canvas && this.ctx && this.box.w > 1) { this.dirty = false; this.draw(store.project) } }

  seek(t: number) {
    this.t = Math.max(0, Math.min(store.project.dur, t)); this.free = null; this.last = null; this.dirty = true
    if (this.playing) this.start()
  }
  /** To the start of a frame, `by` frames on. */
  step(by: number) { const f = store.project.fps; this.pause(); this.seek((Math.round(this.t * f) + by) / f) }
  toggle = () => (this.playing ? this.pause() : this.play())
  play() { const p = store.project, end = this.part?.[1] ?? p.dur; if (this.t >= end - 1e-3) this.t = this.part?.[0] ?? 0; this.free = null; this.playing = true; this.last = null; this.settle = 40; this.pace = 0; this.start(); this.tell() }
  pause() { if (!this.playing) return; this.playing = false; this.scale = 1; this.hush(); this.dirty = true; this.last = null; this.tell() }
  private start() {
    this.from = { t: this.t, at: performance.now() / 1000 }
    this.hush()
    if (store.project.sounds.length) { this.audio ??= new AudioContext(); void this.audio.resume(); this.schedule(store.project) }
  }
  /** A sound card takes a moment to wake, the first time seconds. The picture does not wait: sound joins it once the card's clock runs. */
  private get awake() { return this.audio?.state === 'running' && this.audio.currentTime > 0 }

  private frame(now: number) {
    // No oftener than the eye needs, as on the map: every second picture of a 144 Hz screen.
    if (this.busy || (this.playing && now - this.before < 9.5)) return
    const p = store.project
    if (this.playing) {
      if (!this.voices.length && p.sounds.length && this.awake) { this.t = this.from.t + now / 1000 - this.from.at; this.schedule(p) }
      this.t = this.voices.length ? Math.max(this.heardFrom.t, this.heardFrom.t + this.audio!.currentTime - this.heardFrom.at) : this.from.t + Math.max(0, now / 1000 - this.from.at)
      const [a, b] = this.part ?? [0, p.dur]
      if (this.t >= b) { if (this.loop) { this.t = a + ((this.t - a) % Math.max(0.05, b - a)); this.start(); this.last = null } else { this.t = b; this.pause() } }
      if (this.before) this.govern(now - this.before)
      this.dirty = true
    } else if (now - this.restock > 700 && !this.stage.parts.life.has('munificent')) { this.restock = now; this.dirty = true } // ships come in one by one
    this.before = this.playing ? now : 0
    if (!this.dirty || !this.canvas || !this.ctx || this.box.w < 2) return
    this.dirty = false
    this.draw(p)
  }

  private draw(p: Project) {
    const q = this.quality === 'auto' ? this.scale : this.quality, dpr = Math.min(devicePixelRatio, 2, p.w / this.box.w * 1.0001, Math.sqrt(5e6 / (this.box.w * this.box.h))) || 1, pw = Math.max(16, Math.round(this.box.w * dpr * q)), ph = Math.max(16, Math.round(this.box.h * dpr * q))
    this.stage.size(p.w, p.h, pw, ph, this.wants(p), p.style.back !== 'space')
    const k = (this.take = this.stage.shoot(p, this.t, null, 0, [0, 0], 1, this.free)), c = this.canvas!, w = Math.round(this.box.w * dpr), h = Math.round(this.box.h * dpr)
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    this.boxes = this.stage.flat(this.ctx!, paint, p, k, this.playing ? this.last : null, w / this.stage.W)
    this.last = this.t
    for (const f of this.ticks) f()
  }
  /** Is there any depth of field in it? It needs the depth of the scene, which costs a little. */
  private wants(p: Project) { const d = p.scene.dof; return d !== undefined && (typeof d !== 'number' || d > 0) }

  private govern(ms: number) {
    if (ms > 250 || document.hidden) return
    this.pace = this.pace ? this.pace + (ms - this.pace) * 0.08 : ms
    if (this.settle-- > 0 || this.quality !== 'auto') return
    if (this.pace > 21 && this.scale > 0.5) { this.scale = Math.max(0.5, this.scale * 0.82); this.settle = 45 }
    else if (this.pace < 12 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.1); this.settle = 160 }
  }

  // -- sound ------------------------------------------------------------------------------

  sound(src: string) {
    let s = this.sounds.get(src)
    if (!s) this.sounds.set(src, (s = asset(src).then(async (b) => {
      if (!b) return null
      const buf = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await b.arrayBuffer())
      this.waves.set(src, buf); this.tell()
      if (this.playing) this.schedule(store.project)
      return buf
    }).catch(() => null)))
    return s
  }
  private heardFrom = { t: 0, at: 0 }
  private hush() { for (const v of this.voices) try { v.stop() } catch { /* had not begun */ } this.voices = [] }
  private schedule(p: Project) {
    this.hush()
    const a = this.audio
    if (!a) { if (p.sounds.length && this.playing) this.start(); return }
    if (!this.awake) return
    const at = a.currentTime + 0.04
    this.heardFrom = { t: this.t, at }
    this.voices = lay(a, a.destination, p, this.waves, this.t, at)
    // Silence is heard too: it keeps the clock running where no sound lies.
    if (p.sounds.length) { const s = a.createConstantSource(); s.offset.value = 0; s.connect(a.destination); s.start(at); this.voices.push(s) }
  }

  dispose() { this.stop(); this.hush(); void this.audio?.close(); for (const p of this.pictures.values()) if (p && (p.image as HTMLImageElement).src?.startsWith('blob:')) URL.revokeObjectURL((p.image as HTMLImageElement).src); this.stage.leave() }
}

/** Lay a project's sounds on an audio context, starting `t` seconds into the project at the context's time `at`. The export uses the same. */
export function lay(a: BaseAudioContext, to: AudioNode, p: Project, waves: Map<string, AudioBuffer>, t: number, at: number) {
  const out: AudioScheduledSourceNode[] = []
  for (const s of p.sounds) {
    const buf = waves.get(s.src), end = Math.min(s.end, p.dur)
    if (!buf || s.off || end <= t || s.end <= s.start) continue
    const src = a.createBufferSource(), g = a.createGain(), begin = Math.max(t, s.start), len = end - begin, off = s.from + begin - s.start
    if (off >= buf.duration) continue
    src.buffer = buf; src.connect(g).connect(to)
    // The loudness at 25 points a second, which is smoother than anybody hears.
    const n = Math.max(2, Math.ceil(len * 25)), curve = new Float32Array(n), level = (x: number) => num(s.gain, x - s.start, 1) * (s.fadeIn > 0 ? Math.min(1, (x - s.start) / s.fadeIn) : 1) * (s.fadeOut > 0 ? Math.min(1, Math.max(0, (s.end - x) / s.fadeOut)) : 1)
    for (let i = 0; i < n; i++) curve[i] = level(begin + (len * i) / (n - 1))
    g.gain.setValueCurveAtTime(curve, at + begin - t, len)
    src.start(at + begin - t, off, len)
    out.push(src)
  }
  return out
}

/** A .cube file: the usual format for colour looks. */
export function cube(text: string) {
  const rows = text.split(/\r?\n/), n = +(rows.find((r) => r.startsWith('LUT_3D_SIZE'))?.split(/\s+/)[1] ?? 0), rgb: number[] = []
  for (const r of rows) if (/^\s*-?[\d.]/.test(r)) rgb.push(...r.trim().split(/\s+/).slice(0, 3).map(Number))
  if (!(n >= 2 && n <= 129) || rgb.length !== n * n * n * 3 || rgb.some((v) => !Number.isFinite(v))) throw new Error('Only 3D .cube files work here.')
  return { n, rgb: Float32Array.from(rgb) }
}
