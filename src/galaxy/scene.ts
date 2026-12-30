/**
 * The galaxy viewport.
 *
 * Deliberately NOT a React component. The render loop runs at display rate and
 * touches camera, buffers and labels every frame; routing any of that through
 * React state would re-render the whole UI 60 times a second for no benefit.
 * React owns the panels, this class owns the canvas, and they talk through the
 * narrow API at the bottom (setLayers / highlight / jump / ride / surface + callbacks).
 *
 * Every camera move is a Shot: a function of 0..1 that places the camera, plus a cue,
 * the moment late in the move when the interface may come in.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Lanes, Planet, RegionShape } from '../types.ts'
import { picture, send, unasked } from './assets.ts'
import { minPxOf, moonBatch, placeAll, planetBatch, type PlanetBatch } from './planets.ts'
import { GalaxyVolume, Nebulae, Stars, Stations, sunSprites } from './deepsky.ts'
import { Grid, RegionNames, Ribbons, buildBorders, buildLanes, buildRoute, cellAt, type GridMeta } from './overlays.ts'
import { COVER } from './lens.ts'
import { Post } from './post.ts'
import { NEIGHBOURS, Neighbours, Reaches, Sky, type Bake } from './sky.ts'
import { Life, WRECK_AT } from './life.ts'
import { WRECKED, type Exit } from '../data/network.ts'

export type Layers = { grid: boolean; routes: boolean; regions: boolean; labels: boolean; haze: boolean; bridge: boolean; life: boolean }

/** Everything the map is made of, on loan. */
export type Parts = ReturnType<Galaxy['lend']>

export type GalaxyOptions = {
  canvas: HTMLCanvasElement
  overlay: HTMLElement
  planets: Planet[]
  lanes: Lanes
  regions: RegionShape[]
  meta: GridMeta
  onPick: (p: Planet | null) => void
  /** Grid square under the pointer, for the readout. */
  onCell: (cell: string | null, p: Planet | null) => void
  /** Whether the camera is down beside a world or up over the map. */
  onNear: (near: boolean) => void
  /** The lanes out of a world, each as points running away from it. */
  ways: (p: Planet) => number[][]
}

/** Opening view: the whole printed grid, tilted. Distance is for a wide window; home() pulls back for narrow ones. */
const HOME = { dir: new THREE.Vector3(0, 0.83, 0.56).normalize(), dist: 332, target: new THREE.Vector3(0, 0, 9) }
const FOV = 42
const UP = new THREE.Vector3(0, 1, 0)
const { lerp, smoothstep, clamp } = THREE.MathUtils
/** Every half float as a screen byte, through the film curve and encoding the output pass gives the map. */
const TONE = Uint8ClampedArray.from({ length: 65536 }, (_, h) => { const c = Math.max(0, THREE.DataUtils.fromHalfFloat(h)) * 0.8, a = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0, 1); return 255 * (a < 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055) })
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Away smartly, a long settle: the curve every camera move shares. */
const swift = (k: number) => 1 - (1 - k ** 2) ** 2.5
/** Dead stop from full speed: dropping out of hyperspace. */
const drop = (k: number) => (k >= 1 ? 1 : 1 - 2 ** (-9 * k))
/** The css `ease`, for what fades by hand. */
const ease = (x: number) => { let a = 0, b = 1; for (let i = 0; i < 14; i++) { const s = (a + b) / 2; if (0.75 * s * (1 - s) ** 2 + 0.75 * s * s * (1 - s) + s ** 3 < x) a = s; else b = s } return 0.3 * a * (1 - a) ** 2 + 3 * a * a * (1 - a) + a ** 3 }
const REST = { streak: 0, tunnel: 0, flash: 0, rush: 0, roll: 0, fov: FOV }

/** A name on its way in or out: from where, since when, and the share of the full time it takes. */
type Fade = { to: number; from: number; t0: number; k: number }

type Shot = {
  ms: number
  draw: (k: number) => void
  /** 0..1, when the interface may arrive. */
  at: number
  cue?: () => void
  /** Skipping goes here rather than to the end, so there is always an arrival. */
  skipTo?: number
  /** No further than this until the map is ready to be seen. */
  hold?: number
  end?: () => void
}

export class Galaxy {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private post: Post
  /** The view's size, CSS px. Kept, because asking the page for it can force a layout. */
  private W = 1
  private H = 1

  private sky: Sky
  private neighbours = new Neighbours()
  private reaches: Reaches
  private life = new Life()
  /** Worlds the story leaves in pieces, and whether each is drawn as its rubble just now. */
  private lost = new Map<Planet, boolean>()
  private far: HTMLElement[] = []
  private volume: GalaxyVolume
  private stars: Stars
  private nebulae!: Nebulae
  private stations!: Stations
  private batch!: PlanetBatch
  private grid: Grid
  private names: RegionNames
  private borders: ReturnType<typeof buildBorders>
  private lanes: Ribbons
  private route: Ribbons | null = null
  private onRoute = new Set<number>()
  /** The selected world's own moons and suns. */
  private system: { moons: ReturnType<typeof moonBatch>; suns: THREE.Mesh } | null = null

  private planets: Planet[]
  private slot = new Map<number, number>()
  private at = new Map<number, { x: number; z: number; r: number }>()
  private shown: boolean[] = []
  private hovered: Planet | null = null
  /** A world the interface is pointing at, when the pointer itself is on none. */
  private hint: Planet | null = null
  private selected: Planet | null = null

  private tags = new Map<number, { el: HTMLElement; on: boolean; off: number; fade: Fade; tone: string; turned: number }>()
  private fading = false
  private marks: HTMLElement[] = []
  private reticle = document.createElement('div')
  private safeArea: { left: number; right: number; top: number; bottom: number }[] = []

  private pointer = { x: 0, y: 0, on: false, down: false }
  private shot: (Shot & { t0: number }) | null = null
  private fx = { ...REST }
  private rise = 0
  /** Where the map was before going down to a world, to come back up to. */
  private perch: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null
  private from: { x: number; z: number; w: number } | null = null
  private jumps = 0
  private near = false
  /** How far out the ways are named, in world radii: outside the planet's own rings, where it has them. */
  private girth() { return (this.selected?.look?.p[6] ?? 0) > 0 ? 2.72 : 1.78 }
  /** `a` is the bearing on which the lane leaves. */
  private exits: { el: HTMLElement; id: number; a: number; x: number; y: number; side: number; w: number }[] = []
  /** 0 to 1 as you come to rest beside a world. */
  private settled = 0
  /** Layer weights, eased every frame, so nothing on the map ever pops. */
  private lay = { grid: 1, routes: 1, regions: 1, haze: 0, disc: 0, dim: 0 }
  private lit: string | null = null
  private member: ((p: Planet) => boolean) | null = null
  private pickable: ((p: Planet) => boolean) | null = null
  private level = 1
  private reveal = { t0: 0, ms: 1 }
  private clock = new THREE.Clock()
  private time = 0
  private dpr = 1
  /** Share of full resolution, and what the governor goes by: seconds a frame, and what that was before its last cut. */
  private scale = 1
  private pace = 0
  private before = Infinity
  private settle = 200
  private retries = 2
  /** Last time anything was asked of the map, and last time it was drawn. */
  private awake = performance.now()
  private drawn = 0
  /** Did the camera move since the last frame? */
  private moved = true
  private pose = new Float64Array(32)
  /** The sky can be drawn; and the whole map can. */
  private ready = false
  private whole = false
  /** Instruments that follow the view: called after each frame in which it changed. */
  readonly ticks = new Set<() => void>()
  private raf = 0
  private running = true
  private ro: ResizeObserver
  private opts: GalaxyOptions
  private core: THREE.Vector3
  private layers: Layers = { grid: true, routes: true, regions: true, labels: true, haze: true, bridge: true, life: true }

  constructor(opts: GalaxyOptions) {
    this.opts = opts
    this.planets = opts.planets
    const flow = calm() ? 0 : 1, core = (this.core = new THREE.Vector3(opts.meta.centre[0], 0, opts.meta.centre[1]))
    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x010205, 1)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    // Reading the compiler's log stops the page until the graphics card has nothing else to do.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 2400)
    this.controls = new OrbitControls(this.camera, opts.canvas)
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.06, rotateSpeed: 0.5, zoomSpeed: 1.1, panSpeed: 0.8, zoomToCursor: true, minDistance: 0.95, maxDistance: 620, minPolarAngle: 0.02, maxPolarAngle: Math.PI - 0.02, autoRotateSpeed: 0.35 })
    this.controls.target.copy(HOME.target)

    this.sky = new Sky(this.renderer)
    const light = picture('img/galaxy.webp')
    this.stars = new Stars(core, light)
    this.post = new Post(this.renderer)
    this.scene.add(this.life.sun, this.life.sun.target, this.sky.dome, this.stars.group)
    // First of all, what the title plays over: the driver builds it while the rest is made here.
    const { last, steps } = this.post, sky = Promise.all([this.ripe(this.sky.dome), this.ripe(this.stars.group), this.ripe(this.sky.bake.what, true), this.ripe(steps, true), this.renderer.compileAsync(last, this.camera)]).then(async () => {
      if (!this.running) return
      this.sky.bake.run(); this.dusk = true; this.peek()
      // The card has a tenth of a second's work from that. Frames come once it is done, and only then may anything move.
      for (let i = 0; i < 3; i++) await this.frames()
    })
    this.reaches = new Reaches(this.renderer, core)
    this.volume = new GalaxyVolume(this.renderer, core, light, this.frames)
    this.grid = new Grid(opts.meta)
    this.names = new RegionNames(opts.regions, opts.meta)
    this.borders = buildBorders(opts.regions)
    this.lanes = buildLanes(opts.lanes, flow)
    this.unripe.add(this.volume.plane, this.neighbours.group, this.reaches.group, this.life.group, this.grid.mesh, this.borders.glow.mesh, this.borders.lines.mesh, this.names.group, this.lanes.mesh)
    this.populate()

    this.reticle.className = 'reticle'
    this.reticle.innerHTML = '<i></i><i></i><i></i><i></i>'
    opts.overlay.appendChild(this.reticle)
    this.far = NEIGHBOURS.map((n) => { const d = document.createElement('div'); d.className = 'far-label'; d.innerHTML = `<b>${n.name}</b>beyond ${n.by}`; opts.overlay.appendChild(d); return d })

    const c = opts.canvas
    c.addEventListener('pointermove', this.onMove)
    c.addEventListener('pointerleave', this.onLeave)
    c.addEventListener('pointerdown', this.onDown)
    c.addEventListener('click', this.onClick)
    c.addEventListener('wheel', this.onWheel, { passive: true })
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(c)
    // Dev handle: camera and layer state from the console.
    ;(globalThis as unknown as { galaxy?: Galaxy }).galaxy = this
    this.resize()
    this.aim(this.home(), HOME.target)
    this.loop()
    // Without the title nothing hides the galaxy's way in: it is there from the first frame.
    this.built = this.build(sky).then(() => { if (!this.shot) this.lay.haze = this.lay.disc = 1; this.whole = this.ready = true; this.wake() })
    // With reduced motion there is no title: the first thing seen is the map. And a driver that cannot build shaders to the side would stop the title in its tracks.
    this.overture = calm() || !this.renderer.extensions.has('KHR_parallel_shader_compile') ? this.built : Promise.race([sky, this.built])
  }
  /** Settles once there is something to see: all of the map, or for the title, the sky it plays over. */
  readonly built: Promise<void>
  readonly overture: Promise<void>
  /** Draw once unseen, behind the opening line: the first draw of anything takes longest. */
  private peek() {
    if (!this.dusk || this.ready) return
    if (this.volume.plane.parent) this.volume.render(this.renderer, this.camera, HOME.dist)
    this.post.render(this.scene, this.camera)
  }
  private dusk = false

  /** What is not drawn yet: a thing first seen before its shaders are built stops the page until they are. */
  private unripe = new THREE.Group()
  /** Have the driver build a thing's shaders off to the side, so the page stays alive meanwhile. `alone`: it is drawn by itself, not with the map and its light. */
  private ripe(o: THREE.Object3D, alone = false) {
    const r = this.renderer
    r.setRenderTarget(this.post.target)
    const built = r.compileAsync(o, this.camera, alone ? null : this.scene)
    r.setRenderTarget(null)
    return built
  }
  /** Each part of the map joins when it can be drawn: at once while there is no sky yet, from then on one a frame. */
  private async build(sky: Promise<void>) {
    const { volume, reaches } = this, needs = new Map<THREE.Object3D, Bake>([[volume.plane, volume.bake], [reaches.group, reaches.bake]])
    const jobs = [...this.unripe.children].map(async (o) => {
      const bake = needs.get(o), join = () => { if (o.parent !== this.unripe) return; bake?.run(); this.scene.add(o); this.peek() }
      await Promise.all([this.ripe(o), bake && this.ripe(bake.what, true), o === volume.plane && this.ripe(volume.pass, true)])
      if (this.dusk) await this.queue(join, this.frames)
      else if (this.running) join()
    })
    jobs.push(sky, volume.came, this.stars.came)
    // One stubborn shader must not keep the map from opening.
    await Promise.race([Promise.all(jobs), new Promise((done) => setTimeout(done, 8000))])
    if (this.running) this.warm(this.kept)
  }
  /** Things only seen beside a world. Kept, or their shaders would be thrown away and built again at every visit. */
  private kept = new THREE.Group().add(sunSprites(1), this.life.sample())
  /** The next frame. False if the map is gone by then. */
  private frames = async () => { await new Promise(requestAnimationFrame); return this.running }
  /** Until the camera stands still: nothing that takes a while may share a frame with a move. */
  private rest = async () => { do await this.frames(); while (this.running && (!this.whole || this.shot)); return this.running }
  /** One queue for all: six ships arrive together, and each would send its own a frame. */
  private sent: Promise<unknown> = Promise.resolve()
  private queue(work: () => unknown, turn = this.rest) { return (this.sent = this.sent.then(turn).then((up) => up && work())) }
  /** Build shaders and send textures over ahead of need, so no move ever stops for them. */
  private async warm(o: THREE.Object3D) {
    const maps = new Set<THREE.Texture>()
    o.traverse((m) => { for (const v of Object.values((m as THREE.Mesh).material ?? {})) if ((v as THREE.Texture | null)?.isTexture) maps.add(v as THREE.Texture) })
    await this.ripe(o)
    for (const t of maps) await this.queue(() => send(this.renderer, t, this.rest))
  }
  /**
   * The room the ships reflect; nothing else is lit by the scene. Making it draws with five shaders, two of them huge, so it is
   * rehearsed first with the drawing left out, to learn what it draws, and those are built off to the side.
   */
  private async studio() {
    // Not in the same moment as the home panel's first portrait.
    await new Promise((r) => setTimeout(r, 500))
    if (!(await this.rest())) return
    const r = this.renderer, draw = r.render, pm = new THREE.PMREMGenerator(r), room = new RoomEnvironment(), cast: THREE.Object3D[] = []
    r.render = (o) => { cast.push(o) }
    pm.fromScene(room, 0.04).dispose()
    // The rehearsal leaves its last axis behind, and the first blur of the real one goes by whatever is there.
    ;(pm as unknown as { _blurMaterial: THREE.ShaderMaterial })._blurMaterial.uniforms.poleAxis.value = new THREE.Vector3(0, 1, 0)
    r.render = draw
    const seen = new Set<unknown>()
    await Promise.all(cast.filter((o) => { const m = (o as THREE.Mesh).material ?? o; return !seen.has(m) && seen.add(m) }).map((o) => this.ripe(o, true)))
    await this.queue(() => { this.scene.environment = pm.fromScene(room, 0.04).texture; this.scene.environmentIntensity = 0.3; pm.dispose() })
  }

  /** Build everything that stands for a record in the dataset. */
  private populate() {
    const worlds = this.planets.filter((p) => !p.kind || p.kind === 'world'), core = new THREE.Vector3(this.opts.meta.centre[0], 0, this.opts.meta.centre[1])
    this.at = placeAll(this.planets)
    this.batch = planetBatch(worlds, this.at, core)
    this.slot = new Map(worlds.map((p, i) => [p.id, i]))
    this.nebulae = new Nebulae(this.planets.filter((p) => p.kind === 'nebula' || p.kind === 'cluster' || p.kind === 'belt'))
    this.stations = new Stations(this.planets.filter((p) => p.kind === 'station' || p.kind === 'ringworld'), this.planets.filter((p) => p.kind === 'belt'), core, (o) => this.ripe(o))
    ;(this.whole ? this.scene : this.unripe).add(this.batch.group, this.nebulae.mesh, this.stations.group)
    this.shown = this.planets.map(() => true)
    const gone = worlds.filter((p) => WRECKED.has(p.name))
    this.lost = new Map(gone.map((p) => [p, false]))
    this.life.setWrecks(gone.map((p) => ({ p, x: this.at.get(p.id)!.x, z: this.at.get(p.id)!.z })))
    this.light()
  }
  private clear() {
    for (const o of [this.batch.group, this.nebulae.mesh, this.stations.group]) o.removeFromParent()
    this.batch.dispose(); this.nebulae.dispose(); this.stations.dispose()
  }

  // -- input ---------------------------------------------------------------

  private downAt = { x: 0, y: 0 }
  private wake = () => { this.awake = performance.now() }
  private onDown = (e: PointerEvent) => { this.wake(); this.downAt = { x: e.clientX, y: e.clientY }; this.controls.autoRotate = false }
  private onWheel = () => { this.wake(); this.controls.autoRotate = false }
  private onMove = (e: PointerEvent) => {
    this.wake()
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, on: true, down: e.buttons !== 0 }
  }
  private onLeave = () => { this.wake(); this.under = [null, null]; this.pointer.on = false; this.hovered = null; this.grid.hover(null); this.opts.onCell(null, null) }
  private onClick = (e: MouseEvent) => {
    // A drag that ends over a world must not also select it.
    if (this.shot || Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 4) return
    // Resolve the target here: a tap has no hover before it to go by.
    const r = this.renderer.domElement.getBoundingClientRect()
    this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, on: true, down: false }
    this.hover()
    this.opts.onPick(this.hovered)
  }

  /** A world's radius on screen, px, including the floor that keeps far worlds visible. */
  private screenR(p: Planet, dist: number) {
    const px = this.pxAt(dist)
    return !p.kind || p.kind === 'world' ? Math.max(this.at.get(p.id)!.r / px, minPxOf(p)) : Math.max((p.kind === 'nebula' ? 1.1 : 0.55) / px, 6)
  }
  /** World units per CSS pixel at a distance. */
  private pxAt(dist: number) { return (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist) / this.H }

  private v = new THREE.Vector3()
  /** Project every drawn world once a frame; hover, labels and reticles all read this. */
  private screen: { p: Planet; x: number; y: number; r: number; d: number }[] = []
  private project() {
    const { W, H } = this
    this.screen.length = 0
    for (let i = 0; i < this.planets.length; i++) {
      if (!this.shown[i]) continue
      const p = this.planets[i], q = this.at.get(p.id)!, v = this.v.set(q.x, 0, q.z), d = v.distanceTo(this.camera.position)
      v.project(this.camera)
      if (v.z > 1 || v.x < -1.08 || v.x > 1.08 || v.y < -1.08 || v.y > 1.08) continue
      this.screen.push({ p, x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, r: this.screenR(p, d), d })
    }
  }

  private under: [string | null, Planet | null] = [null, null]
  private hover() {
    const { x, y, on, down } = this.pointer
    if (!on || down) return
    // Whichever world's edge is nearest the cursor wins; where dots overlap, the better known one.
    let best: Planet | null = null, off = 11
    for (const s of this.screen) { if (this.pickable && !this.pickable(s.p)) continue; const d = Math.max(0, Math.hypot(s.x - x, s.y - y) - s.r) - s.p.n * 3; if (d < off) { off = d; best = s.p } }
    this.hovered = best
    this.renderer.domElement.style.cursor = best ? 'pointer' : ''
    const o = this.camera.position, dir = this.v.set((x / this.W) * 2 - 1, 1 - (y / this.H) * 2, 0.5).unproject(this.camera).sub(o)
    const t = -o.y / dir.y, cell = best ? best.grid : t > 0 ? cellAt(this.opts.meta, o.x + dir.x * t, o.z + dir.z * t) : null
    if (cell === this.under[0] && best === this.under[1]) return
    this.under = [cell, best]
    this.grid.hover(cell)
    this.opts.onCell(cell, best)
  }

  // -- html layer ------------------------------------------------------------

  /** Reuse one element per slot: a node per world would thrash layout every frame. */
  private pool(list: HTMLElement[], i: number, cls: string) {
    if (!list[i]) { list[i] = document.createElement('div'); list[i].className = cls; this.opts.overlay.appendChild(list[i]) }
    return list[i]
  }

  /**
   * World names, most important first, dropped where they would overlap.
   *
   * How close the camera is decides how many names the map can carry: from far off
   * only the worlds the galaxy is organised around, up close everything local.
   * Each name keeps its own element while it is up, so it can fade in and out.
   */
  private drawLabels(dist: number) {
    this.fading = false
    const still = calm()
    const { W, H } = this, now = performance.now()
    this.passing = this.life.crowd.map((o) => { const r = (0.5 * o.scale.y) / this.pxAt(o.position.distanceTo(this.camera.position)), v = this.v.copy(o.position).project(this.camera); return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, r } })
    for (const t of this.tags.values()) t.on = false
    if (this.layers.labels && this.fx.tunnel === 0 && this.fx.streak < 0.1) {
      const lit = this.member, floor = dist > 230 ? 0.6 : dist > 130 ? 0.46 : dist > 75 ? 0.26 : dist > 40 ? 0.14 : 0
      const CELL = 12, cols = Math.ceil(W / CELL) + 1, taken = new Uint8Array(cols * (Math.ceil(H / CELL) + 1))
      const mark = (x0: number, y0: number, x1: number, y1: number, test: boolean) => {
        for (let y = Math.max(0, (y0 / CELL) | 0); y <= Math.min(H / CELL, y1 / CELL); y++) for (let x = Math.max(0, (x0 / CELL) | 0); x <= Math.min(cols - 1, x1 / CELL); x++) { if (test) { if (taken[y * cols + x]) return true } else taken[y * cols + x] = 1 }
        return false
      }
      for (const r of this.safeArea) mark(r.left, r.top, r.right, r.bottom, false)
      // Big discs are pictures; do not print other worlds' names across them.
      for (const s of this.screen) if (s.r > 14) mark(s.x - s.r * 0.8, s.y - s.r * 0.8, s.x + s.r * 0.8, s.y + s.r * 0.8, false)
      for (const o of this.passing) mark(o.x - o.r, o.y - o.r * 0.5, o.x + o.r, o.y + o.r * 0.5, false)
      for (const e of this.exits) mark(e.x - (e.side < 0 ? 120 : 0), e.y - 10, e.x + (e.side < 0 ? 0 : 120), e.y + 10, false)
      const known = new Set(this.exits.map((e) => e.id))
      // A planet that fills the view needs no caption, nor does one that is named as a way out.
      const cand = this.screen.filter((s) => s.r < 90 && s.p !== this.selected && !known.has(s.p.id) && (s.p === this.hovered || s.p === this.hint || this.onRoute.has(s.p.id) || (s.p.n >= (lit ? floor * 0.55 : floor) && (!lit || lit(s.p)))))
      const rank = (s: { p: Planet; d: number }) => (s.p === this.hovered || s.p === this.hint ? 8 : s.p.n + (this.onRoute.has(s.p.id) ? 2 : 0) - (s.d / (dist + 1)) * 0.12)
      let used = 0
      for (const { s } of cand.map((s) => ({ s, k: rank(s) })).sort((a, b) => b.k - a.k)) {
        if (used >= 120) break
        const held = s.p === this.hovered || s.p === this.hint, w = s.p.name.length * (s.p.big ? 7.4 : 6.6) + 8, x = s.x + s.r + 6
        if (!held && mark(x - 2, s.y - 7, x + w, s.y + 7, true)) continue
        mark(x - 2, s.y - 7, x + w, s.y + 7, false)
        used++
        const tone = held ? ' held' : this.onRoute.has(s.p.id) ? ' stop' : ''
        let t = this.tags.get(s.p.id)
        if (!t) {
          const el = document.createElement('div')
          el.className = 'tag'; el.textContent = s.p.name
          this.opts.overlay.appendChild(el)
          this.tags.set(s.p.id, (t = { el, on: true, off: 0, fade: { to: 0, from: 0, t0: -1e9, k: 1 }, tone, turned: -1e9 }))
        }
        t.on = true; t.off = 0
        // Only while its colour changes: a transition in waiting doubles what every step of every name costs.
        if (t.tone !== tone) { t.tone = tone; t.turned = now }
        const cls = `tag on${s.p.big ? ' big' : ''}${s.p.kind && s.p.kind !== 'world' ? ' object' : ''}${tone}${now - t.turned < 200 ? ' turn' : ''}`
        if (t.el.className !== cls) t.el.className = cls
        t.el.style.transform = `translate3d(${x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`
        if (still) t.el.style.opacity = ''
        else this.fade(t, 1, now)
      }
    }
    const places = new Map<number, (typeof this.screen)[number]>()
    for (const s of this.screen) if (this.tags.has(s.p.id)) places.set(s.p.id, s)
    for (const [id, t] of this.tags) {
      if (t.on) continue
      if (!t.off) { t.off = now; t.el.classList.remove('on', 'held'); if (t.tone === ' held') { t.tone = ''; t.el.classList.add('turn') } }
      if (!still) this.fade(t, 0, now)
      const s = places.get(id)
      if (!s || now - t.off > 240) { t.el.remove(); this.tags.delete(id) }
      else t.el.style.transform = `translate3d(${(s.x + s.r + 6).toFixed(1)}px,${s.y.toFixed(1)}px,0)`
    }
  }

  /**
   * As a css transition would do it, turning back half way included. Names come and go hundreds of times in one move, and every
   * transition tells the page when it starts, ends and is cut: that took longer than all the rest of the frame.
   * With reduced motion few do, and the style sheet sees to it.
   */
  private fade(t: { el: HTMLElement; fade: Fade }, to: number, now: number) {
    const f = t.fade, part = () => Math.min(1, (now - f.t0) / (220 * f.k || 1)), level = () => f.from + (f.to - f.from) * ease(part())
    if (f.to !== to) { const e = ease(part()); Object.assign(f, { from: level(), k: e * f.k + 1 - f.k, t0: now, to }) }
    else if (f.t0 < 0) return
    t.el.style.opacity = level().toFixed(3)
    if (part() < 1) this.fading = true
    else f.t0 = -1e9
  }

  /** Ships and creatures crossing the view, px: names give way to them. */
  private passing: { x: number; y: number; r: number }[] = []

  private drawMarks(dist: number) {
    const { W, H } = this
    let used = 0
    if (this.lay.grid > 0.5 && dist > 9 && !this.shot) for (const m of this.grid.marks) {
      const v = this.v.set(m.x, 0, m.z).project(this.camera), x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H
      if (v.z > 1 || x < 0 || x > W || y < 64 || y > H - 150 || this.safeArea.some((r) => x > r.left - 8 && x < r.right + 8 && y > r.top - 8 && y < r.bottom + 8)) continue
      const d = this.pool(this.marks, used++, 'grid-label')
      if (d.textContent !== m.t) d.textContent = m.t
      d.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
      d.style.display = ''
    }
    for (let i = used; i < this.marks.length; i++) this.marks[i].style.display = 'none'
  }

  /** Names for the two galaxies next door, over each. */
  private drawFar(level: number) {
    const { W, H } = this
    NEIGHBOURS.forEach((n, i) => {
      const v = this.v.set(...n.at), r = (n.r * 0.55) / this.pxAt(v.distanceTo(this.camera.position))
      v.project(this.camera)
      const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H - r - 48, on = level > 0.5 && this.layers.labels && !this.selected && v.z < 1 && Math.abs(x / W - 0.5) < (this.layers.bridge && W > 900 ? 0.31 : 0.45) && y > 30 && y < H - 170 && !this.safeArea.some((q) => x > q.left - 45 && x < q.right + 45 && y > q.top - 36 && y < q.bottom) && !this.passing.some((q) => Math.abs(x - q.x) < q.r + 40 && Math.abs(y + 16 - q.y) < q.r * 0.6 + 16)
      this.far[i].classList.toggle('on', on)
      if (on) this.far[i].style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
    })
  }

  private drawReticle() {
    const p = this.hovered ?? this.hint, s = p && p !== this.selected && !this.shot ? this.screen.find((q) => q.p === p) : undefined, el = this.reticle
    el.classList.toggle('on', !!s && s.r < 120)
    if (!s) return
    const r = Math.max(10, s.r * 1.2 + 6)
    el.style.transform = `translate3d(${(s.x - r).toFixed(1)}px,${(s.y - r).toFixed(1)}px,0)`
    el.style.width = el.style.height = `${(r * 2).toFixed(1)}px`
  }

  /**
   * Put each way out on its lane, a little way off the world.
   * Labels on one side are spread so none covers another.
   */
  private drawExits(fade: number) {
    const at = this.selected && this.at.get(this.selected.id), { W, H } = this
    if (!at || !this.exits.length) return
    const R = at.r * this.girth() * 1.07, hub = this.v.set(at.x, 0, at.z).project(this.camera), hx = ((hub.x + 1) / 2) * W, hy = ((1 - hub.y) / 2) * H, disc = at.r / this.pxAt(this.camera.position.distanceTo(this.controls.target)) + 12
    this.exits.forEach((e) => {
      const p = this.v.set(at.x + Math.cos(e.a) * R, 0, at.z + Math.sin(e.a) * R).project(this.camera)
      e.x = ((p.x + 1) / 2) * W; e.y = ((1 - p.y) / 2) * H; e.side = e.x < hx ? -1 : 1
    })
    for (const side of [-1, 1]) {
      const row = this.exits.filter((e) => e.side === side).sort((a, b) => a.y - b.y)
      for (const e of row) { const dy = Math.abs(e.y - hy); if (dy < disc) { const x = hx + side * Math.sqrt(disc * disc - dy * dy); if ((e.x - x) * side < 0) e.x = x } }
      for (let pass = 0; pass < 3; pass++) for (let i = 1; i < row.length; i++) { const gap = 27 - (row[i].y - row[i - 1].y); if (gap > 0) { row[i - 1].y -= gap / 2; row[i].y += gap / 2 } }
    }
    for (const e of this.exits) {
      // Would the name run under a wing? Then hang it on the other side of its mark.
      const w = e.w, x0 = e.side < 0 ? e.x - w : e.x, hit = (l: number) => l < 4 || l + w > W - 4 || this.safeArea.some((r) => l < r.right && l + w > r.left && e.y + 12 > r.top && e.y - 12 < r.bottom)
      if (hit(x0) && !hit(e.side < 0 ? e.x : e.x - w)) e.side = -e.side
      e.el.style.transform = `translate3d(${e.x.toFixed(1)}px,${e.y.toFixed(1)}px,0)`
      e.el.dataset.side = e.side < 0 ? 'l' : 'r'
      e.el.style.opacity = String(fade)
      e.el.style.visibility = fade < 0.05 ? 'hidden' : 'visible'
    }
  }

  // -- loop ----------------------------------------------------------------

  /**
   * Drawn no oftener than the eye needs: up to about 100 times a second while anything
   * moves (72 on a 144 Hz screen), and about 30 once the map is at rest. A laptop that
   * draws flat out heats up, and then it draws everything slowly.
   */
  private loop = (now = performance.now()) => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.loop)
    if (this.guest) { this.guest(now); return }
    if (!this.ready) { this.clock.getDelta(); return }
    if (now - this.drawn < (this.busy ? 9.5 : 32)) return
    this.drawn = now
    this.step()
  }
  private get busy() { return this.moved || this.fading || !!this.shot || (!!this.selected && !calm()) || this.life.playing || performance.now() - this.awake < 1500 }

  private aim(pos: THREE.Vector3, target: THREE.Vector3) {
    this.camera.position.copy(pos)
    this.controls.target.copy(target)
    this.camera.up.copy(UP)
    this.camera.lookAt(target)
  }

  private play(s: Shot) {
    // A move that cuts the title short has to raise the curtain for it.
    if (this.shot?.hold) this.shot.cue?.()
    this.controls.autoRotate = false
    this.shot = { ...s, t0: performance.now() }
    if (calm()) { this.shot = null; this.controls.autoRotate = false; s.draw(1); Object.assign(this.fx, REST); s.end?.(); this.from = null; s.cue?.() }
  }
  /** Cut a long journey short: straight to the arrival. */
  hurry(s = this.shot) {
    if (s?.skipTo === undefined) return
    if (s.hold && !this.whole) this.built.then(() => this.hurry(s))
    else s.t0 = Math.min(s.t0, performance.now() - s.ms * s.skipTo)
  }

  private step() {
    const dt = this.clock.getDelta(), still = calm(), s = this.shot
    if (!still) this.time += Math.min(dt, 0.1)
    this.govern(dt)
    if (s) {
      Object.assign(this.fx, REST)
      if (s.hold && !this.whole) s.t0 = Math.max(s.t0, performance.now() - s.ms * s.hold)
      const k = Math.min(1, (performance.now() - s.t0) / s.ms)
      s.draw(k)
      if (k >= s.at && s.cue) { const cue = s.cue; s.cue = undefined; cue() }
      // A cue may itself have started the next move.
      if (k >= 1 && this.shot === s) { this.shot = null; this.from = null; Object.assign(this.fx, REST); s.end?.(); this.controls.autoRotate = !still && !!this.selected }
    }
    this.controls.enabled = !this.shot
    if (!this.shot) this.controls.update(dt)
    if (this.fx.roll) this.camera.rotateZ(this.fx.roll)
    this.frame(dt)
  }

  private frame(dt = 0.016) {
    const cam = this.camera, { W, H } = this, dist = cam.position.distanceTo(this.controls.target), t = this.time, still = calm(), fx = this.fx, lay = this.lay, L = this.layers
    const soft = (rate: number) => (still ? 1 : 1 - Math.exp(-dt * rate))
    for (const [k, v] of [['grid', L.grid], ['routes', L.routes], ['regions', L.regions], ['haze', L.haze], ['disc', L.haze && this.volume.ready], ['dim', !!this.lit]] as const) lay[k] += ((v ? 1 : 0) - lay[k]) * soft(9)

    // Lift the subject clear of the console below it, or of the sheet on a phone.
    this.rise += ((this.selected ? (W < 900 ? H * 0.19 : H * 0.045) : 63) - this.rise) * soft(5)
    cam.fov = fx.fov
    cam.setViewOffset(W, H, 0, this.rise, W, H)
    cam.updateMatrixWorld()
    const px = this.pxAt(1), near = dist < 16 && !!this.selected
    if (near !== this.near && !this.shot) { this.near = near; this.opts.onNear(near) }

    // The page is only touched while something it follows is moving, or has only just stopped.
    const pose = this.pose
    this.moved = false
    cam.matrixWorld.elements.forEach((v, i) => { const q = cam.projectionMatrix.elements[i]; if (Math.abs(v - pose[i]) > 1e-6 || Math.abs(q - pose[i + 16]) > 1e-7) this.moved = true; pose[i] = v; pose[i + 16] = q })
    const stir = this.moved || this.fading || !!this.shot || this.life.playing || performance.now() - this.awake < 1500
    if (stir) {
      this.project()
      if (this.shot) this.hovered = null
      else this.hover()
      this.drawLabels(dist); this.drawMarks(dist); this.drawReticle()
    }
    for (const [p, was] of this.lost) { const q = this.at.get(p.id)!, near = cam.position.distanceTo(this.v.set(q.x, 0, q.z)) < WRECK_AT; if (near !== was) { this.lost.set(p, near); this.light() } }

    const focus = this.selected ? 1 - smoothstep(dist, 4, 24) : 0, at = this.selected && this.at.get(this.selected.id), u = this.batch.uniforms
    this.batch.frame(cam, px, t)
    if (at) u.uFocus.value.set(at.x, 0, at.z, focus)
    else u.uFocus.value.w = 0
    if (this.from) u.uFrom.value.set(this.from.x, 0, this.from.z, this.from.w)
    else u.uFrom.value.set(1e6, 0, 1e6, 0)
    u.uDim.value = lay.dim

    // The ways out are named once the camera has come to rest beside a world.
    const want = !!at && !this.shot && dist < 9
    this.settled = still ? +want : clamp(this.settled + (want ? dt / 0.9 : -dt / 0.2), 0, 1)
    if (stir || this.settled < 1) this.drawExits(smoothstep(this.settled, 0.6, 1) * (1 - smoothstep(dist, 5, 9)))

    this.nebulae.frame(cam, px, t, 1 - 0.8 * lay.dim); this.stations.frame(cam, px, t, still, this.selected, focus)
    this.volume.level = this.level * lay.disc * (1 - 0.45 * lay.dim)
    const deep = lay.haze
    this.sky.frame(cam, this.selected?.region ?? this.lit, dt, still, deep)
    this.stars.frame(cam, px, this.dpr, deep, this.sky.stars)
    const out = deep * smoothstep(dist, 12, 110) * (1 - 0.4 * lay.dim)
    this.neighbours.frame(t, out); this.reaches.frame(px, this.dpr, out); if (stir) this.drawFar(fx.tunnel ? 0 : out)
    this.life.on = L.life
    if (this.whole && !this.shot && t > 1.2) this.life.load(() => this.studio(), (o) => this.warm(o))
    this.life.frame({ cam, px, dpr: this.dpr, t, dt: Math.min(dt, 0.1), dist, still, overview: !this.selected && !this.shot && !this.lit && dist > 150 && !document.hidden, core: this.core }, at ?? null)
    this.names.frame(dist, lay.regions, this.lit, lay.dim); this.grid.frame(dist, lay.grid)

    // Lines are for reading the map; let them recede when a planet is the subject.
    const recede = 0.42 + 0.58 * smoothstep(dist, 3, 30)
    if (this.route) { const k = still ? 1 : clamp((performance.now() - this.reveal.t0) / this.reveal.ms, 0, 1); this.route.u.uReveal.value = k >= 1 ? 1e9 : this.route.length * swift(k) }
    for (const r of [this.lanes, this.borders.lines, this.borders.glow, this.route]) {
      if (!r) continue
      r.frame(px, t)
      r.u.uOpacity.value = r === this.route ? 1 : r === this.lanes ? recede * lay.routes * (this.route ? 0.4 : 1) * (1 - 0.6 * lay.dim) : lay.regions * (r === this.borders.glow ? smoothstep(dist, 3, 46) : recede)
      if (r === this.borders.lines || r === this.borders.glow) r.u.uHi.value.set(this.litId, lay.dim)
      r.mesh.visible = r.u.uOpacity.value > 0.004
    }
    if (this.system) {
      this.system.moons.batch.frame(cam, px, t); this.system.moons.place(t)
      ;((this.system.suns.material as THREE.ShaderMaterial).uniforms.uFade as THREE.IUniform).value = 1 - smoothstep(dist, 7, 22)
    }
    const l = this.post.lens.uniforms
    l.uStreak.value = fx.streak; l.uTunnel.value = fx.tunnel; l.uFlash.value = fx.flash; l.uRush.value = fx.rush; l.uLeap.value += Math.min(dt, 0.05) * (0.3 + 3.4 * fx.streak); l.uTime.value = t; l.uAspect.value = cam.aspect
    l.uEye.value.set(0.5, 0.5 + this.rise / H)
    // Nothing outside is visible from inside hyperspace, so draw nothing.
    const outside = fx.tunnel < 0.999 && fx.streak < COVER
    if (outside && this.volume.plane.parent) this.volume.render(this.renderer, cam, dist)
    this.post.render(outside ? this.scene : null, cam)
    if (stir) for (const f of this.ticks) f()
  }

  /** Trade resolution for frame rate where the machine cannot hold about 45 a second. */
  private govern(dt: number) {
    // At rest the pace is low on purpose, and a graphics chip needs a second to wake from it: neither says anything.
    if (!this.busy) { this.pace = 0; this.settle = Math.max(this.settle, 110) }
    if (document.hidden || dt > 0.25 || !this.busy) return
    this.pace = this.pace ? this.pace + (dt - this.pace) * 0.04 : dt
    if (this.settle-- > 0) return
    if (this.pace > 0.0225 && this.scale > 0.5) {
      // The last cut changed nothing: it is the screen that is slow, or the browser saving power. Give it back.
      if (this.pace > this.before * 0.93) { this.scale = 1; this.settle = 7200 }
      else { this.before = this.pace; this.scale *= 0.84; this.settle = 90 }
      this.resize()
    } else if (this.pace < 0.0175) {
      this.before = Infinity
      // A stall is often something else on the machine: after ten smooth seconds, try once more.
      if (this.scale < 1 && this.retries > 0 && this.settle < -600) { this.retries--; this.scale = 1; this.settle = 110; this.resize() }
    }
  }

  private resize() {
    if (this.guest) return
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement
    if (!w || !h) return
    this.W = w; this.H = h; this.wake()
    // Past five million pixels nobody sees the difference, but every one still costs.
    const full = Math.min(devicePixelRatio, 2, Math.sqrt(5e6 / (w * h)))
    this.dpr = Math.max(Math.min(0.75, full), full * this.scale)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(w, h, false)
    this.post.resize(Math.round(w * this.dpr), Math.round(h * this.dpr))
    this.volume.resize(w * 0.6 * Math.min(1, this.dpr), h * 0.6 * Math.min(1, this.dpr))
  }

  // -- public API ----------------------------------------------------------

  /** Called by App with the measured panel rects whenever the layout changes. */
  setSafeArea(rects: { left: number; right: number; top: number; bottom: number }[]) { this.safeArea = rects; this.wake() }

  setLayers(l: Partial<Layers>) { this.wake(); Object.assign(this.layers, l) }
  setLook(l: { galaxy: number; bloom: number }) { this.wake(); this.level = l.galaxy; this.post.strength = l.bloom }

  private litId = -1
  /** Bring one region forward and set the rest back. Null lights everything again. */
  highlight(region: string | null) {
    if (region === this.lit) return
    this.lit = region
    this.wake()
    this.member = region ? (p) => p.region === region : null
    // On the way out the old region stays marked while the rest fades back up.
    if (region) { this.litId = this.opts.regions.findIndex((r) => r.name === region); this.light() }
  }
  /** Only these worlds answer the pointer. */
  restrict(fn: ((p: Planet) => boolean) | null) { this.pickable = fn }
  private light() { const on = this.member; for (const p of this.planets) { const i = this.slot.get(p.id); if (i !== undefined) this.batch.show(i, !this.lost.get(p), !!on && !on(p)) } }

  /** The labels for the ways out of the selected world, one element each. */
  setExits(list: { exit: Exit; id: number; el: HTMLElement }[]) {
    const at = this.selected && this.at.get(this.selected.id)
    if (!at) return
    this.wake()
    this.exits = list.slice(0, 10).map(({ exit, id, el }) => {
      // On the lane itself, not where the neighbour happens to lie.
      const R = at.r * this.girth(), p = exit.pts, to = this.at.get(id) ?? at
      let x = to.x, z = to.z
      for (let k = 0; k < p.length; k += 2) if (Math.hypot(p[k] - at.x, p[k + 1] - at.z) >= R) { x = p[k]; z = p[k + 1]; break }
      return { el, id, a: Math.atan2(z - at.z, x - at.x), x: 0, y: 0, side: 1, w: (el.firstElementChild as HTMLElement).offsetWidth + 14 }
    })
  }

  private select(p: Planet | null) {
    if (p?.id === this.selected?.id && !!this.system === !!p) { this.selected = p; return }
    this.selected = p
    if (this.system) { this.scene.remove(this.system.moons.batch.group, this.system.suns); this.system.moons.batch.dispose(); this.system.suns.geometry.dispose(); (this.system.suns.material as THREE.Material).dispose(); this.system = null }
    this.exits = []
    this.life.visit(p, p && this.at.get(p.id)!, p ? this.opts.ways(p) : [], this.core)
    if (!p) { this.controls.autoRotate = false; return }
    const [cx, cz] = this.opts.meta.centre, core = new THREE.Vector3(cx, 0, cz), suns = sunSprites(Math.max(1, Math.min(3, p.suns ?? 1)))
    // In the direction every surface is lit from, so sun and terminator agree.
    const at = this.at.get(p.id)!, dir = new THREE.Vector3(cx - p.x, 0, cz - p.z).normalize().multiplyScalar(0.66).add(new THREE.Vector3(0, 0.7, 0)).normalize()
    suns.position.set(at.x, 0, at.z).addScaledVector(dir, 5.5)
    this.system = { moons: moonBatch(p.kind && p.kind !== 'world' ? { ...p, moons: 0 } : p, at, core), suns }
    this.scene.add(this.system.moons.batch.group, suns)
  }

  // -- shots -----------------------------------------------------------------

  /** Where to stand beside a world: its lit side, high enough to see the lanes lie flat, far enough to fit their names. */
  private stand(p: Planet) {
    const q = this.at.get(p.id)!, target = new THREE.Vector3(q.x, 0, q.z), [cx, cz] = this.opts.meta.centre, { W, H } = this
    const world = !p.kind || p.kind === 'world', ringed = (p.look?.p[6] ?? 0) > 0
    const want = (W < 900 ? Math.min(H * 0.15, W * 0.24) : // The ways out should fit between the wings, but the world must stay the subject.
      Math.min(H * 0.235, Math.max(H * 0.14, (W / 2 - clamp(W * 0.26, 276, 404) - clamp(W * 0.044, 16, 78) - 8) / 1.9))) * (ringed ? 0.68 : 1)
    const size = world ? q.r : p.kind === 'nebula' ? 0.85 : 0.5
    const d = clamp((size * H) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * want), 1.02, 9)
    const sun = Math.atan2(cz - p.z, cx - p.x) + 1.35, dir = new THREE.Vector3(Math.cos(sun), 0.66, Math.sin(sun)).normalize()
    return { target, dir, d, pos: target.clone().addScaledVector(dir, d) }
  }

  /** One continuous move, in log distance, so each zoom step takes equal time and the arrival never lurches. */
  private glide(pos: THREE.Vector3, target: THREE.Vector3, ms: number, o: { roll?: number; rush?: number; at?: number; cue?: () => void } = {}) {
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone(), a = p0.distanceTo(t0), b = pos.distanceTo(target)
    const d0 = p0.sub(t0).normalize(), d1 = pos.clone().sub(target).normalize(), T = new THREE.Vector3(), D = new THREE.Vector3()
    this.play({
      ms, at: o.at ?? 0.6, cue: o.cue,
      draw: (k) => {
        const e = swift(k), d = Math.exp(lerp(Math.log(a), Math.log(b), e)), w = Math.abs(a - b) < 1 ? e : (a - d) / (a - b), hump = Math.sin(Math.PI * e)
        T.lerpVectors(t0, target, w)
        this.aim(D.copy(d0).lerp(d1, e).normalize().multiplyScalar(d).add(T), T)
        this.fx.roll = (o.roll ?? 0) * hump
        this.fx.rush = (o.rush ?? 0) * hump
      },
    })
  }

  /** From the map: straight down to the world, never losing sight of where it lies. */
  dive(p: Planet, cue: () => void) {
    if (!this.selected) this.perch = { pos: this.camera.position.clone(), target: this.controls.target.clone() }
    this.select(p)
    const s = this.stand(p), far = this.camera.position.distanceTo(s.target)
    this.glide(s.pos, s.target, 1100 + Math.min(700, far * 5), { roll: p.x > this.controls.target.x ? -0.12 : 0.12, rush: 1, at: 0.58, cue })
  }

  /** Between neighbours: along the drawn lane, low, the way a ship would take it. */
  ride(p: Planet, exit: Exit, cue: () => void) {
    const a = this.selected && this.at.get(this.selected.id)
    if (!a || !this.near) return this.dive(p, cue)
    const s = this.stand(p), pts = [new THREE.Vector3(a.x, 0, a.z)]
    for (let i = 0; i < exit.pts.length; i += 2) pts.push(new THREE.Vector3(exit.pts[i], 0, exit.pts[i + 1]))
    pts.push(s.target)
    // A smooth curve through the traced points: the camera feels corners the eye forgives.
    const curve = new THREE.CatmullRomCurve3(pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % 4 === 0), false, 'centripetal'), len = curve.getLength()
    const T = new THREE.Vector3(), D = new THREE.Vector3(), chase = new THREE.Vector3(), tan = new THREE.Vector3(), was = new THREE.Vector3()
    const d0 = this.camera.position.distanceTo(this.controls.target), dir0 = this.camera.position.clone().sub(this.controls.target).normalize(), slip = this.controls.target.clone().sub(pts[0])
    this.from = { x: a.x, z: a.z, w: 0 }
    this.select(p)
    let roll = 0
    this.play({
      ms: clamp(1250 + len * 55, 1450, 2700), at: 0.7, cue,
      draw: (k) => {
        const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, u = smoothstep(k, 0, 0.34), v = smoothstep(k, 0.56, 1), hump = Math.sin(Math.PI * k) ** 1.5
        curve.getPointAt(e, T); T.addScaledVector(slip, 1 - u); curve.getTangentAt(e, tan)
        chase.copy(tan).negate().addScaledVector(UP, 0.42).normalize()
        D.copy(dir0).multiplyScalar(1 - u).addScaledVector(chase, u).addScaledVector(UP, 0.35 * u * (1 - u)).normalize()
        D.multiplyScalar(1 - v).addScaledVector(s.dir, v).addScaledVector(UP, 0.35 * v * (1 - v)).normalize()
        this.aim(D.multiplyScalar(lerp(d0, s.d, e) * (1 + 0.55 * hump)).add(T), T)
        // Bank into the bend.
        roll = lerp(roll, clamp((was.lengthSq() ? was.x * tan.z - was.z * tan.x : 0) * 9, -0.3, 0.3), 0.12)
        was.copy(tan)
        this.fx.roll = roll * hump; this.fx.fov = FOV + 15 * hump; this.fx.rush = 0.9 * hump; this.fx.streak = 0.22 * hump
        if (this.from) this.from.w = smoothstep(k, 0.05, 0.3)
      },
    })
  }

  /** Anywhere else: turn to the heading, stars to starlines, the tunnel, and a dead stop at the far end. */
  jump(p: Planet, cue: () => void) {
    if (!this.selected || !this.near) return this.dive(p, cue)
    const s = this.stand(p), here = this.at.get(this.selected.id)!, p0 = this.camera.position.clone(), look = this.controls.target.clone().sub(p0), d0 = look.length()
    look.normalize()
    const head = s.target.clone().sub(p0).setY(0).normalize()
    // Pass beside the world we are leaving, not through it.
    const side = new THREE.Vector3().crossVectors(head, UP)
    if (new THREE.Vector3(here.x, 0, here.z).sub(p0).dot(side) > 0) side.negate()
    const from = s.dir.clone().applyAxisAngle(UP, -0.55).addScaledVector(UP, -0.12).normalize(), D = new THREE.Vector3(), T = new THREE.Vector3(), pos = new THREE.Vector3()
    // The tunnel is a treat twice, and then it is in the way.
    const [A, B] = this.jumps++ < 2 ? [1000, 2100] : [760, 800], C = 1500, ms = A + B + C, a = A / ms, b = (A + B) / ms
    let there = false
    this.play({
      ms, at: b + (C / ms) * 0.2, skipTo: b, cue,
      draw: (k) => {
        const fx = this.fx
        if (k < a) {
          const x = k / a, go = x ** 3.4
          D.copy(look).lerp(head, smoothstep(x, 0, 0.8)).normalize()
          pos.copy(p0).addScaledVector(side, 1.1 * smoothstep(x, 0, 1)).addScaledVector(head, go * 7)
          this.aim(pos, T.copy(pos).addScaledVector(D, d0))
          fx.streak = x ** 1.8; fx.fov = FOV + 44 * go; fx.flash = 0.7 * smoothstep(x, 0.86, 1); fx.rush = x * x
          return
        }
        if (!there) { there = true; this.select(p) }
        const x = clamp((k - b) / (1 - b), 0, 1), e = drop(x), since = x * C
        this.aim(D.copy(from).lerp(s.dir, e).normalize().multiplyScalar(s.d * Math.exp(4.1 * (1 - e))).add(s.target), s.target)
        // The clouds open from the middle of the starlines, and tear back into them at the far end.
        if (k < b) { const t = (k - a) * ms; fx.tunnel = smoothstep(t, 0, 520); fx.streak = 1; fx.flash = Math.max(0.7 * (1 - t / 420), 0.6 * smoothstep(k, b - 0.05, b)); return }
        fx.tunnel = 1 - smoothstep(since, 0, 170); fx.flash = 0.6 * Math.max(0, 1 - since / 300) ** 1.5; fx.streak = Math.max(0, 1 - since / 560) ** 1.6; fx.fov = FOV + 40 * (1 - e); fx.rush = 1 - e
      },
    })
  }

  /** Back up to where the map was. */
  surface(cue: () => void) { const to = this.perch ?? { pos: this.home(), target: HOME.target }; this.leave(to.pos, to.target, cue) }
  resetView(cue: () => void) { this.leave(this.home(), HOME.target, cue) }
  private leave(pos: THREE.Vector3, target: THREE.Vector3, cue: () => void) {
    const q = this.selected && this.at.get(this.selected.id)
    if (q) this.from = { x: q.x, z: q.z, w: 0 }
    this.perch = null
    this.select(null)
    this.glide(pos, target, 1500, { roll: q ? 0.06 : 0, rush: q ? 0.7 : 0.25, at: 0.45, cue })
  }

  /** Light up one named route from end to end, and name the worlds it calls at. */
  showRoute(route: { pts: number[]; ids: number[] } | null, cue: () => void = () => {}) {
    this.onRoute = new Set(route?.ids)
    if (this.route) { this.scene.remove(this.route.mesh); this.route.dispose(); this.route = null }
    if (!route) return
    this.route = buildRoute(route.pts, calm() ? 0 : 1)
    this.reveal = { t0: performance.now() + 350, ms: 1500 }
    this.scene.add(this.route.mesh)
    this.frameUp(route.pts, 26, cue)
  }
  showRegion(name: string, cue: () => void) {
    this.frameUp(this.opts.regions.find((r) => r.name === name)?.ring ?? this.planets.filter((p) => p.region === name).flatMap((p) => [p.x, p.z]), 44, cue)
  }
  /** Fit a set of points between the wings. */
  private frameUp(pts: number[], min: number, cue: () => void) {
    this.select(null)
    this.perch = null
    const b = new THREE.Box3()
    for (let i = 0; i < pts.length; i += 2) b.expandByPoint(this.v.set(pts[i], 0, pts[i + 1]))
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), d = Math.max(min, s.x / Math.max(0.35, this.camera.aspect * 0.42), s.z * 1.75)
    // The near half of a tilted plane takes more of the screen than the far half.
    c.z += s.z * 0.1
    this.glide(c.clone().addScaledVector(HOME.dir, d), c, 1500, { rush: 0.25, at: 0.4, cue })
  }

  /** The first sight of the galaxy: out among the stars, then tilting down, as the films begin. */
  opening(cue: () => void) {
    const pos = this.home(), look = HOME.target.clone().sub(pos), len = look.length(), up = new THREE.Vector3(0, 0.55, -1).normalize(), D = new THREE.Vector3()
    look.normalize()
    // Up out of the dark, even if the map was ready first and has been drawn behind the opening line.
    this.lay.haze = this.lay.disc = this.rise = 0; this.ready = true
    this.play({
      ms: 7300, at: 0.83, skipTo: 0.93, hold: 0.48, cue, // the title (ui/Title.tsx) has landed by then, and up to the hold only sky is in view
      draw: (k) => { const x = clamp((k - 0.48) / 0.52, 0, 1), e = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; this.aim(pos, D.copy(up).lerp(look, e).normalize().multiplyScalar(len).add(pos)) },
    })
  }
  /** The whole map, clear of the logo and the ruler, which keep their size when the window is small. */
  private home() { const { W: w, H: h } = this; return HOME.target.clone().addScaledVector(HOME.dir, HOME.dist * Math.max(1 + Math.max(0, 850 - h) / 1500, 1.26 / (w / h))) }

  /** Bracket a world on the map from outside it. */
  point(p: Planet | null) { this.hint = p; this.wake() }
  /** Bring on one of the rare sights now: `galaxy.event('fleet' | 'battle' | 'pod')` from the console. */
  event(name: 'fleet' | 'battle' | 'pod') { this.life.play(name, { cam: this.camera, core: this.core }) }

  private faces = new Map<number, Promise<string>>()
  /** One world by itself, on black, as an image. Same shader as the map, so it is the same world. */
  portrait(p: Planet) {
    let face = this.faces.get(p.id)
    if (!face) this.faces.set(p.id, (face = this.sit(p)))
    return face
  }
  private async sit(p: Planet, n = 300) {
    if (!(await this.rest())) return ''
    const rt = new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, samples: 4 }), sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50), b = planetBatch([p], new Map([[p.id, { x: 0, z: 0, r: 1 }]]), new THREE.Vector3(-9, 0, 5)), raw = new Uint16Array(n * n * 4)
    cam.position.set(0, 1.1, (p.look?.p[6] ?? 0) > 0 ? 8.4 : 4.6); cam.lookAt(0, 0, 0); cam.updateMatrixWorld()
    // Shaders are kept by how many lights a scene has. One here, as on the map, or this one is built from nothing each time: seconds, with the page stopped.
    sc.add(b.group, new THREE.DirectionalLight())
    b.uniforms.uFrom.value.set(1e6, 0, 1e6, 0)
    b.frame(cam, (2 * Math.tan(THREE.MathUtils.degToRad(15))) / n, 0)
    const was = this.renderer.getClearColor(new THREE.Color()).clone()
    this.renderer.setClearColor(0, 0); this.renderer.setRenderTarget(rt); this.renderer.clear(); this.renderer.render(sc, cam)
    this.renderer.setRenderTarget(null); this.renderer.setClearColor(was, 1)
    await unasked(this.renderer, () => this.renderer.readRenderTargetPixelsAsync(rt, 0, 0, n, n, raw))
    b.dispose(); rt.dispose()
    const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true })!, img = x.createImageData((cv.width = n), (cv.height = n))
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const s = ((n - 1 - j) * n + i) * 4, d = (j * n + i) * 4; for (let k = 0; k < 3; k++) img.data[d + k] = TONE[raw[s + k]]; img.data[d + 3] = 255 }
    x.putImageData(img, 0, 0)
    return new Promise<string>((done) => cv.toBlob((file) => done(file ? URL.createObjectURL(file) : '')))
  }

  /** While somebody else draws the picture (the studio), its frame function. */
  private guest: ((now: number) => void) | null = null
  /**
   * Hand the picture over: the map stops drawing itself, and `draw` is called for every frame instead. What comes back is all the
   * map is made of. `back` takes it home, as it was.
   */
  lend(draw: (now: number) => void) {
    const pos = this.camera.position.clone(), target = this.controls.target.clone(), on = this.selected, perch = this.perch, exits = this.exits, sky = this.stars.group.children[0]
    if (this.shot) { const s = this.shot; this.shot = null; s.draw(1); s.end?.(); s.cue?.() }
    this.from = null; Object.assign(this.fx, REST)
    this.controls.enabled = this.controls.autoRotate = false
    this.hovered = this.hint = null; this.exits = []
    this.life.directed = true
    this.showRoute(null)
    this.guest = draw
    const { renderer, scene, camera, post, neighbours, reaches, life, volume, stars, grid, names, borders, lanes, core } = this
    return {
      renderer, scene, camera, post, sky: this.sky, neighbours, reaches, life, volume, stars, grid, names, borders, lanes, core,
      batch: this.batch, nebulae: this.nebulae, stations: this.stations, planets: this.planets, regions: this.opts.regions, meta: this.opts.meta, slot: this.slot, at: this.at, wrecks: [...this.lost.keys()],
      /** The far stars, which are the sky's and not the disc's. */
      farStars: sky,
      /** Its place on the page, CSS px, and the pose the map was in. */
      canvas: renderer.domElement, was: { pos, target, on: on?.id ?? null },
      select: (p: Planet | null) => { if (p?.id !== this.selected?.id) this.select(p); return this.system },
      system: () => this.system,
      ripe: (o: THREE.Object3D, alone = false) => this.ripe(o, alone),
      /** Ships and what they reflect: asked for once, brought in while the picture rests. */
      stock: () => this.life.load(() => this.studio(), (o) => this.warm(o)),
      back: () => {
        this.guest = null; this.life.directed = false; this.life.quiet()
        this.post.shape(false, false, 4)
        renderer.setClearColor(0x010205, 1)
        const u = this.batch.uniforms
        u.uAll.value = u.uSize.value = u.uDots.value = u.uFine.value = 1
        for (const r of [lanes, borders.lines, borders.glow]) { r.u.uWide.value = 1; r.u.uTint.value.w = 0; r.u.uFlow.value = r === lanes && !calm() ? 1 : 0 }
        this.grid.fat.value = 1; this.grid.tint.value.w = 0; this.volume.fine = 1; this.sky.dome.visible = sky.visible = true
        for (const o of [this.batch.group, this.nebulae.mesh, this.stations.group]) o.visible = true
        for (const p of this.lost.keys()) this.lost.set(p, false)
        this.light()
        this.select(on); this.perch = perch; this.exits = exits
        camera.clearViewOffset(); this.aim(pos, target)
        this.controls.enabled = true; this.near = false
        this.resize(); this.wake()
      },
    }
  }

  /** What the instruments read: height over the subject, heading, and how far along a move we are. */
  get view() {
    const c = this.camera.position, t = this.controls.target, s = this.shot
    return { dist: c.distanceTo(t), bearing: Math.atan2(c.x - t.x, c.z - t.z), tunnel: this.fx.tunnel, streak: this.fx.streak, k: s ? Math.min(1, (performance.now() - s.t0) / s.ms) : null }
  }

  /** Inspectable state, for the console handle. */
  get debug() {
    return { distance: this.camera.position.distanceTo(this.controls.target), camera: this.camera.position.toArray().map((n) => +n.toFixed(2)), target: this.controls.target.toArray().map((n) => +n.toFixed(2)), dpr: this.dpr, visible: this.shown.filter(Boolean).length, selected: this.selected?.name ?? null, calls: this.renderer.info.render.calls }
  }
  /** Where a world is on screen right now, CSS px. For the console. */
  where(name: string) { const p = this.planets.find((q) => q.name === name); if (!p) return null; const { W, H } = this, v = new THREE.Vector3(p.x, 0, p.z).project(this.camera); return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H } }

  dispose() {
    this.running = false
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    const c = this.renderer.domElement
    c.removeEventListener('pointermove', this.onMove); c.removeEventListener('pointerleave', this.onLeave); c.removeEventListener('pointerdown', this.onDown); c.removeEventListener('click', this.onClick); c.removeEventListener('wheel', this.onWheel)
    this.select(null); this.showRoute(null); this.clear()
    for (const x of [this.controls, this.sky, this.neighbours, this.reaches, this.life, this.volume, this.stars, this.grid, this.names, this.borders.lines, this.borders.glow, this.lanes, this.post, this.renderer]) x.dispose()
    for (const d of [...this.marks, ...this.far, ...[...this.tags.values()].map((t) => t.el), this.reticle]) d.remove()
  }
}
