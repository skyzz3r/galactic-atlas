/**
 * The project, on the real map.
 *
 * `set` puts every part of the engine in the state one moment calls for, with nothing eased and
 * nothing remembered, so frames may be drawn in any order and come out the same. The preview
 * draws moments as they come; an export (render.ts) asks for them one by one.
 */
import * as THREE from 'three'
import type { Lanes, Planet, RegionShape } from '../types.ts'
import type { Galaxy, Parts } from '../galaxy/scene.ts'
import type { Event } from '../galaxy/life.ts'
import { dice } from '../galaxy/dice.ts'
import { buildPath, type Ribbons } from '../galaxy/overlays.ts'
import { minPxOf, PLAIN } from '../galaxy/planets.ts'
import { WRECK_AT } from '../galaxy/life.ts'
import { cutBetween, eyeOf, takeAt, type Take } from './camera.ts'
import { course } from './course.ts'
import { extras, type Extra } from './extras.ts'
import { Film } from './film.ts'
import { during, val, type Layer, type Pose, type Project } from './model.ts'
import type { Atlas, Box, Ctx, Pic, Sight } from './gfx/types.ts'

export type World = { planets: Planet[]; lanes: Lanes; regions: RegionShape[] }
/** Drawn by a function handed in, so the engine does not depend on how the flat layers look. */
export type Painter = (ctx: Ctx, p: Project, sight: Sight, atlas: Atlas) => Map<string, Box>

const RAD = Math.PI / 180, SHORT = 1080
const { smoothstep } = THREE.MathUtils
const lit = (c: string) => new THREE.Color().setStyle(c)
/** Frame units: the short side is 1080. */
export const unitsOf = (w: number, h: number) => { const k = SHORT / Math.min(w, h); return { W: w * k, H: h * k } }

/** A region, filled: light laid on the galaxy's plane, with hatching if wanted. */
function field(ring: number[]) {
  const s = new THREE.Shape(); s.moveTo(ring[0], -ring[1]); for (let i = 2; i < ring.length; i += 2) s.lineTo(ring[i], -ring[i + 1])
  const u = { uCol: { value: new THREE.Color() }, uFill: { value: 0 }, uHatch: { value: 0 }, uTime: { value: 0 } }
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 uCol; uniform float uFill, uHatch, uTime; varying vec2 p; void main(){ float x=(p.x+p.y)*.42-uTime*.12, w=fwidth(x), l=smoothstep(.5-w,.5+w,abs(fract(x)-.5)*2.); gl_FragColor=vec4(uCol*uFill*mix(1.,.25+1.9*l,uHatch),1.); }' }))
  m.position.y = -0.01; m.frustumCulled = false; m.renderOrder = 1
  return { m, u }
}

type Prop = { key: string; o: THREE.Object3D; free: () => void; ribbon?: Ribbons; field?: ReturnType<typeof field> }
type Cast = { key: string; ev: Event | null; s: number }

export class Stage {
  readonly parts: Parts
  readonly film: Film
  /** Frame units, and device pixels to one. */
  W = 1920; H = 1080; k = 1
  private jitter: [number, number] = [0, 0]
  private sized = ''
  private props = new Map<string, Prop>()
  private cast = new Map<string, Cast>()
  private roots = new Map<Extra, THREE.Group>()
  private dressed: Project['worlds'] = {}
  private spot = ''
  private memory = new Map<string, unknown>()
  private v = new THREE.Vector3()
  private patched = new WeakSet<THREE.Material>()
  /** The camera of an event is the one there was when it began. */
  private then = new THREE.PerspectiveCamera(42, 16 / 9, 0.02, 2400)
  readonly atlas: Atlas
  readonly ready: Promise<unknown>
  private byId: Map<number, Planet>

  constructor(galaxy: Galaxy, readonly world: World, draw: (now: number) => void, picture: (src: string) => Pic | null) {
    this.parts = galaxy.lend(draw)
    this.film = new Film(this.parts.renderer, this.parts.post)
    this.byId = new Map(world.planets.map((p) => [p.id, p]))
    this.atlas = { planets: world.planets, world: (id) => this.byId.get(id), lanes: world.lanes, regions: world.regions, meta: this.parts.meta, picture }
    this.ready = this.parts.ripe(this.film.cast, true)
    this.parts.stock()
  }

  /** The size of the frame, frame units, and of the picture, device pixels. `samples`: how finely edges are drawn. */
  size(w: number, h: number, pw: number, ph: number, depth: boolean, clear: boolean, samples = 4, gas = 0.6) {
    const { renderer, post, volume } = this.parts, u = unitsOf(w, h)
    this.W = u.W; this.H = u.H; this.k = pw / u.W
    post.shape(clear, depth, samples)
    const now = `${pw} ${ph} ${gas}`
    if (now === this.sized) return
    this.sized = now
    renderer.setPixelRatio(1); renderer.setSize(pw, ph, false)
    post.resize(pw, ph); this.film.resize(pw, ph); volume.resize(Math.min(2600, pw * gas), Math.min(2600, ph * gas))
  }

  private aim(cam: THREE.PerspectiveCamera, k: Take) {
    const { W, H, jitter } = this, { az, pol } = k.pose
    cam.fov = k.fov; cam.aspect = W / H; cam.position.set(...k.eye)
    // Straight down has an up as well: the way the bearing points.
    cam.up.set(-Math.cos(pol) * Math.sin(az), Math.sin(pol), -Math.cos(pol) * Math.cos(az)); cam.lookAt(...k.at)
    if (k.roll) cam.rotateZ(k.roll * RAD)
    cam.setViewOffset(W, H, -k.shift[0] * W - jitter[0], -k.shift[1] * H - jitter[1], W, H)
    cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert()
  }

  /** Lay a project's own dress over the worlds it names. */
  private dress(p: Project) {
    if (p.worlds === this.dressed) return
    const { batch, slot, at } = this.parts
    for (const id of new Set([...Object.keys(this.dressed), ...Object.keys(p.worlds)])) {
      const w = p.worlds[id], q = this.byId.get(+id), i = slot.get(+id)
      if (w === this.dressed[id] || !q || i === undefined) continue
      const l = q.look ?? PLAIN
      batch.paint(i, w ? { ...l, t: w.t ?? l.t, c: w.c ?? l.c, a: w.a ?? l.a, p: w.p ?? l.p } : l, w?.density)
      batch.radius(i, at.get(+id)!.r * (w?.size ?? 1))
    }
    this.dressed = p.worlds; this.spot = ''
  }

  /** Who is shown, and who is set back. Only looked at again when the answer may have changed. */
  private light(p: Project) {
    const { batch, slot, wrecks, camera, at } = this.parts, { regions, ids } = p.style.spot
    const near = wrecks.filter((w) => { const q = at.get(w.id)!; return camera.position.distanceTo(this.v.set(q.x, 0, q.z)) < WRECK_AT }).map((w) => w.id)
    const key = JSON.stringify([regions, ids, near])
    if (key === this.spot) return
    this.spot = key
    const all = !regions.length && !ids.length, one = new Set(ids), in_ = new Set(regions), gone = new Set(near)
    for (const q of this.world.planets) { const i = slot.get(q.id); if (i !== undefined) batch.show(i, !gone.has(q.id) && !p.worlds[q.id]?.hide, !all && !one.has(q.id) && !in_.has(q.region)) }
  }

  /** Paths and lit regions stand in the scene itself, so worlds pass in front of them. */
  private build(p: Project, t: number, px: number, clock: number) {
    const { scene, regions } = this.parts, seen = new Set<string>()
    for (const l of p.layers) {
      if (l.type !== 'path' && l.type !== 'region') continue
      const d = during(l, t)
      if (!d) continue
      const of = val(l, 'of', t) as string, key = l.type === 'region' ? `g${val(l, 'region', t)}` : of === 'route' ? `r${val(l, 'route', t)}` : `${of}${JSON.stringify(val(l, 'ids', t))}`
      let x = this.props.get(l.id)
      if (x?.key !== key) {
        x?.free(); this.props.delete(l.id)
        if (l.type === 'region') {
          const ring = regions.find((r) => r.name === val(l, 'region', t))?.ring
          if (!ring) continue
          const f = field(ring), edge = buildPath([...ring, ring[0], ring[1]], 0), o = new THREE.Group().add(f.m, edge.mesh)
          x = { key, o, field: f, ribbon: edge, free: () => { scene.remove(o); f.m.geometry.dispose(); f.m.material.dispose(); edge.dispose() } }
        } else {
          const pts = of === 'route' ? this.world.lanes.routes.find((r) => r.n === (val(l, 'route', t) as number))?.pts ?? [] : course(this.world.lanes, this.world.planets, val(l, 'ids', t), of === 'straight')
          if (pts.length < 4) continue
          const b = buildPath(pts, 0)
          x = { key, o: b.mesh, ribbon: b, free: () => { scene.remove(b.mesh); b.dispose() } }
        }
        scene.add(x.o); this.props.set(l.id, x)
      }
      seen.add(l.id)
      const drawn = l.in.k === 'draw' ? d.a : 1, on = (l.in.k === 'draw' ? 1 : d.a) * (1 - d.b), c = lit(val(l, 'color', t))
      x.o.visible = on > 0.002
      const r = x.ribbon!
      r.frame(px, clock); r.u.uTint.value.set(c.r, c.g, c.b, 1)
      if (x.field) {
        const u = x.field.u; u.uCol.value.copy(c); u.uFill.value = (val(l, 'fill', t) as number) * 0.5 * on; u.uHatch.value = val(l, 'hatch', t); u.uTime.value = clock
        r.u.uOpacity.value = (val(l, 'edge', t) as number) * on; r.u.uWide.value = 0.8; r.u.uReveal.value = drawn >= 1 ? 1e9 : r.length * drawn
      } else {
        const to = (val(l, 'draw', t) as number) * drawn
        r.u.uFlow.value = val(l, 'flow', t); r.u.uWide.value = val(l, 'width', t); r.u.uOpacity.value = (val(l, 'alpha', t) as number) * on
        r.u.uReveal.value = to >= 0.9999 ? 1e9 : r.length * to; r.u.uFrom.value = (val(l, 'tail', t) as number) * r.length - 0.001
      }
    }
    for (const [id, x] of this.props) if (!seen.has(id)) { if (p.layers.some((l) => l.id === id)) x.o.visible = false; else { x.free(); this.props.delete(id) } }
  }

  /** Ships and creatures of the project. They come on by the camera of the moment they begin, and are run up to the moment asked for. */
  private direct(p: Project, t: number, px: number, clock: number) {
    const { life, core } = this.parts
    for (const l of p.layers) {
      if (l.type !== 'event') continue
      const d = during(l, t), key = JSON.stringify([l.p, l.start, l.end, p.w, p.h]), len = l.end - l.start
      let x = this.cast.get(l.id)
      if (x && (!d || x.key !== key || d.t < x.s - 1e-6 || d.t > x.s + 0.6)) { x.ev?.end(); this.cast.delete(l.id); x = undefined; life.quiet() }
      if (!d) continue
      const ctx = { cam: this.parts.camera, px, dpr: this.k, t: clock, dt: 0, dist: 0, still: false, overview: false, core }
      if (!x) {
        const ev = this.enter(p, l, len)
        // Its models may still be on their way: ask again next time.
        if (!ev) continue
        this.cast.set(l.id, (x = { key, ev, s: 0 }))
      }
      const steps = Math.min(1200, Math.ceil((d.t - x.s) * 30 - 1e-6)), dt = steps ? (d.t - x.s) / steps : 0
      for (let i = 1; i < steps; i++) { ctx.dt = dt; x.ev!.frame(x.s + dt * i, ctx); life.age(px, this.k, dt) }
      ctx.dt = dt; x.ev!.frame(d.t, ctx); life.age(px, this.k, dt)
      x.s = d.t
    }
    for (const [id, x] of this.cast) if (!p.layers.some((l) => l.id === id)) { x.ev?.end(); this.cast.delete(id) }
  }
  private enter(p: Project, l: Layer, len: number): Event | null {
    const { life } = this.parts, cam = this.then, k = takeAt(p, l.start, this.world), of = val(l, 'of', 0) as string, size = val(l, 'size', 0) as number, was = this.jitter
    this.jitter = [0, 0]; this.aim(cam, k); this.jitter = was
    if (of !== 'fly') return life.cast(of as 'pod', cam, dice((val(l, 'seed', 0) as number) * 7717), true, size, Math.max(4, len))
    const far = (val(l, 'near', 0) as number) * Math.max(k.pose.d, 0.6), spot = (x: string, y: string) => { const v = new THREE.Vector3(((val(l, x, 0) as number) / 100) * 2 - 1, 1 - ((val(l, y, 0) as number) / 100) * 2, 0.5).unproject(cam).sub(cam.position).normalize(), f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); return v.multiplyScalar(far / Math.max(0.2, v.dot(f))).add(cam.position) }
    // Coming nearer as it passes: a ship on a course square to the view looks like a cut-out.
    const a = spot('fx', 'fy'), b = spot('tx', 'ty'); b.lerp(cam.position, 0.28)
    return life.pass(val(l, 'ship', 0), a, b, new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), size * far * 0.34, len)
  }

  /** Put the whole map in the state of this moment. Returns whether anything outside can be seen. */
  private set(p: Project, k: Take, gas: number) {
    const q = this.parts, { camera: cam } = q, { H, k: dpr } = this, s = k.s, st = k.style, t = k.clock, space = st.back === 'space'
    this.aim(cam, k)
    const px = (2 * Math.tan((k.fov * RAD) / 2)) / H, dist = Math.hypot(k.eye[0] - k.at[0], k.eye[1] - k.at[1], k.eye[2] - k.at[2]), on = k.on === null ? null : this.byId.get(k.on) ?? null
    this.dress(p); this.light(p)
    const system = q.select(on), at = on ? q.at.get(on.id)! : null, from = k.from === null ? null : q.at.get(k.from), focus = at && st.shrink ? 1 - smoothstep(dist, 4, 24) : 0

    const u = q.batch.uniforms
    q.batch.group.visible = s.worlds > 0.002
    q.batch.frame(cam, px, t); u.uAll.value = s.worlds; u.uSize.value = s.size; u.uDots.value = s.dots; u.uFine.value = dpr; u.uDim.value = (1 - s.others) / 0.95
    if (at) u.uFocus.value.set(at.x, 0, at.z, focus); else u.uFocus.value.set(1e6, 0, 1e6, 0)
    if (from) u.uFrom.value.set(from.x, 0, from.z, 0); else u.uFrom.value.set(1e6, 0, 1e6, 0)
    q.nebulae.mesh.visible = s.nebulae > 0.002; q.nebulae.frame(cam, px, t, s.nebulae); q.stations.group.visible = s.worlds > 0.5; q.stations.frame(cam, px, t, false, on, focus)

    // A world cut out of its background should not bring the galaxy behind it along.
    const deep = space ? 1 : smoothstep(dist, 12, 110)
    q.volume.level = s.galaxy * deep; q.volume.fine = gas
    q.sky.dome.visible = q.farStars.visible = space
    const region = st.mood ?? on?.region ?? null, out = smoothstep(dist, 12, 110)
    q.sky.set(cam, region, st.mood ? 1 : 1 - smoothstep(dist, 24, 150), t, s.gas, s.gas)
    q.stars.group.visible = s.stars * deep > 0.002; q.stars.frame(cam, px, dpr, s.stars * deep, q.sky.stars)
    q.neighbours.frame(t, out * s.far); q.reaches.frame(px, dpr, out * s.far)

    const read = st.recede ? dist : 1e3, single = st.spot.regions.length === 1 && !st.spot.ids.length ? this.world.regions.findIndex((r) => r.name === st.spot.regions[0]) : -1, dim = 1 - s.others, recede = 0.42 + 0.58 * smoothstep(read, 3, 30)
    q.names.frame(read, s.names, single >= 0 ? st.spot.regions[0] : null, single >= 0 ? dim : 0); q.names.group.visible = s.names > 0.002
    q.grid.frame(read, s.grid); q.grid.hover(null); q.grid.fat.value = dpr
    const tint = (v: THREE.Vector4, c: string | null) => { if (c) { const x = lit(c); v.set(x.r, x.g, x.b, 1) } else v.w = 0 }
    tint(q.grid.tint.value, st.gridColor)
    for (const [r, o, w, c] of [[q.lanes, recede * s.lanes, s.laneW, st.laneColor], [q.borders.lines, recede * s.borders, s.borderW, st.borderColor], [q.borders.glow, smoothstep(read, 3, 46) * s.borderGlow * Math.min(1, s.borders * 4), 1, st.borderColor]] as const) {
      r.frame(px, t); r.u.uOpacity.value = o; r.u.uWide.value = w; tint(r.u.uTint.value, c); r.mesh.visible = o > 0.004
      if (r !== q.lanes) r.u.uHi.value.set(single, single >= 0 ? dim : 0)
    }
    q.lanes.u.uFlow.value = st.flow
    this.build(p, k.t, px, t)
    if (system) {
      system.moons.batch.group.visible = s.moons > 0.002; system.moons.batch.uniforms.uAll.value = s.moons; system.moons.batch.uniforms.uFine.value = dpr; system.moons.batch.frame(cam, px, t); system.moons.place(t)
      ;((system.suns.material as THREE.ShaderMaterial).uniforms.uFade as THREE.IUniform).value = (1 - smoothstep(dist, 7, 22)) * s.suns
    }
    q.life.on = s.ships > 0.02
    q.life.frame({ cam, px, dpr, t, dt: 0, dist, still: false, overview: false, core: q.core }, at)
    this.direct(p, k.t, px, t)
    this.more(p, k)
    if (!space) this.keepAlpha()
    return !(k.tunnel >= 0.999 || k.streak >= 0.72)
  }

  /** What was put in from outside the interface (extras.ts). */
  private more(p: Project, k: Take) {
    const { scene } = this.parts, here = new Set(extras.values())
    for (const [x, root] of this.roots) if (!here.has(x)) { scene.remove(root); this.roots.delete(x) }
    for (const x of here) {
      if (!x.frame) continue
      let root = this.roots.get(x)
      if (!root) { this.roots.set(x, (root = new THREE.Group())); scene.add(root) }
      x.frame({ root, k, t: k.t, p, stage: this })
    }
  }

  /** What only adds light must leave the alpha channel alone, or the whole frame would come out solid. */
  private keepAlpha() {
    this.parts.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined
      if (!m || Array.isArray(m) || this.patched.has(m)) return
      this.patched.add(m)
      if (m.blending === THREE.AdditiveBlending) Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })
    })
  }

  /** Add the light of the scene at `t` to the frame: moment `part` of `parts`. False if the lens makes the picture itself then (a jump): that needs `shoot`. */
  expose(p: Project, t: number, part: number, parts: number, shift: [number, number], gas: number) {
    const q = this.parts, k = takeAt(p, t, this.world)
    this.prepare(k, p, shift, gas)
    this.film.expose(q.scene, q.camera, k, this.sharp(k), part, parts)
    this.jitter = [0, 0]
  }
  /** Develop what was exposed, as the lens is at `t`. */
  settle(p: Project, t: number) { const k = takeAt(p, t, this.world); this.film.set(k, this.W, this.H, 1); this.film.settle() }
  /** Is any of this time spent in the lens rather than in the scene? */
  jumping(p: Project, a: number, b: number) { return [a, (a + b) / 2, b].some((t) => { const k = takeAt(p, Math.max(0, t), this.world); return k.streak > 0 || k.tunnel > 0 || k.flash > 0.001 || k.rush > 0.002 || k.s.glitch > 0 }) }
  private far(k: Take) { return Math.hypot(k.eye[0] - k.at[0], k.eye[1] - k.at[1], k.eye[2] - k.at[2]) }
  /** Focused on the face of the world it looks at, not on its middle. */
  private sharp(k: Take) { const far = this.far(k), on = k.on === null ? undefined : this.parts.at.get(k.on); return Math.max(0.05, (on ? Math.max(far - on.r, far * 0.3) : far) * Math.exp(k.s.focus * 1.4)) }
  /** Everything before the scene is drawn. Returns whether anything outside can be seen. */
  private prepare(k: Take, p: Project, shift: [number, number], gas: number) {
    const q = this.parts, space = k.style.back === 'space'
    this.jitter = [shift[0] / this.k, shift[1] / this.k]
    q.renderer.setClearColor(space ? 0x010205 : 0x000000, space ? 1 : 0)
    const outside = this.set(p, k, gas)
    q.volume.seed = shift[0] || shift[1] ? shift[0] + 0.5 : 0
    if (outside && q.volume.plane.parent) q.volume.render(q.renderer, q.camera, this.far(k))
    return outside
  }

  /** Draw the scene at `t`. `part` and `parts`: one of several moments of a frame, `shift` device pixels off; without them, straight to the screen. */
  shoot(p: Project, t: number, part: number | null = null, parts = 0, shift: [number, number] = [0, 0], gas = 1, free: Pose | null = null): Take {
    const q = this.parts, k = takeAt(p, t, this.world)
    if (free) { k.pose = { ...free }; k.eye = eyeOf(free); k.at = [free.x, free.y, free.z]; k.roll = free.roll; k.fov = free.fov; k.streak = k.tunnel = k.flash = 0; k.rush = k.s.edge; k.on = this.beside(free); k.from = null }
    const outside = this.prepare(k, p, shift, gas)
    this.film.set(k, this.W, this.H, parts)
    this.film.shoot(outside ? q.scene : null, q.camera, k, this.sharp(k), part)
    this.jitter = [0, 0]
    return k
  }

  /** Only turn the camera to a moment, for the flat layers, without drawing. */
  look(p: Project, t: number): Take { const k = takeAt(p, t, this.world); this.aim(this.parts.camera, k); this.parts.batch.uniforms.uSize.value = k.s.size; this.parts.batch.uniforms.uDots.value = k.s.dots; return k }

  /** The world a camera held by hand is beside. */
  beside(v: Pose): number | null {
    if (v.d > 30) return null
    let best: number | null = null, near = 1.6
    for (const [id, q] of this.parts.at) { const d = Math.hypot(q.x - v.x, q.z - v.z); if (d < near) { near = d; best = id } }
    return best
  }

  /** Where a thing on the map is in the frame, frame units. */
  see = (x: number, y: number, z: number) => {
    const c = this.parts.camera, v = this.v.set(x, y, z), d = v.distanceTo(c.position)
    v.applyMatrix4(c.matrixWorldInverse)
    if (v.z > -c.near) return null
    v.applyMatrix4(c.projectionMatrix)
    return { x: ((v.x + 1) / 2) * this.W, y: ((1 - v.y) / 2) * this.H, d }
  }
  /** How large a world is in the frame, `d` away: its radius, frame units. */
  across(p: Project, id: number, d: number) {
    const q = this.parts.at.get(id)!, w = this.byId.get(id)!, px = (2 * Math.tan((this.parts.camera.fov * RAD) / 2) * d) / this.H, world = !w.kind || w.kind === 'world'
    return world ? Math.max((q.r * (p.worlds[id]?.size ?? 1) * this.parts.batch.uniforms.uSize.value) / px, minPxOf(w) * this.parts.batch.uniforms.uDots.value) : Math.max((w.kind === 'nebula' ? 1.1 : 0.55) / px, 6)
  }
  /** Everything big enough to hide something, nearest first. Made when first asked for in a frame. */
  private discs(p: Project) {
    const out: { id: number; x: number; y: number; r: number; d: number }[] = []
    for (const [id, q] of this.parts.at) { const s = this.see(q.x, 0, q.z); if (!s || s.d > 60) continue; const r = this.across(p, id, s.d); if (r > 12) out.push({ id, ...s, r }) }
    return out
  }

  /** Draw the flat layers of this moment on a context that is already at `scale` device pixels a frame unit. `last`: the time of the frame before, if this one follows it. */
  flat(ctx: Ctx, paint: Painter, p: Project, k: Take, last: number | null, scale: number) {
    let discs: ReturnType<Stage['discs']> | null = null
    const follows = last !== null && k.t >= last && k.t - last < 0.4 && !cutBetween(p, last, k.t)
    const sight: Sight = {
      W: this.W, H: this.H, k: scale, t: k.t, dt: follows ? k.t - last! : null, see: this.see, place: (id) => this.parts.at.get(id), on: k.on, pose: k.pose, tunnel: k.tunnel, streak: k.streak, memory: this.memory,
      radius: (id) => { const q = this.parts.at.get(id), s = q && this.see(q.x, 0, q.z); return s ? this.across(p, id, s.d) : 0 },
      hidden: (id) => { const q = this.parts.at.get(id), s = q && this.see(q.x, 0, q.z); if (!s) return true; discs ??= this.discs(p); return discs.some((o) => o.id !== id && o.d < s.d && Math.hypot(o.x - s.x, o.y - s.y) < o.r * 0.97) },
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.setTransform(scale, 0, 0, scale, 0, 0)
    const boxes = paint(ctx, p, sight, this.atlas)
    for (const x of extras.values()) if (x.draw) { ctx.save(); x.draw(ctx, sight, p); ctx.restore() }
    return boxes
  }
  /** A new project: nothing carries over from the old one. */
  forget() { this.memory.clear(); for (const x of this.cast.values()) x.ev?.end(); this.cast.clear(); for (const x of this.props.values()) x.free(); this.props.clear() }

  /** The world under a point of the frame, frame units. */
  pick(x: number, y: number, p: Project): number | null {
    let best: number | null = null, off = 14
    for (const w of this.world.planets) { const q = this.parts.at.get(w.id)!, s = this.see(q.x, 0, q.z); if (!s) continue; const d = Math.max(0, Math.hypot(s.x - x, s.y - y) - this.across(p, w.id, s.d)) - w.n * 3; if (d < off) { off = d; best = w.id } }
    return best
  }
  /** Where the line of sight through a point of the frame meets the galaxy's plane. */
  ground(x: number, y: number): { x: number; z: number } | null {
    const c = this.parts.camera, d = this.v.set((x / this.W) * 2 - 1, 1 - (y / this.H) * 2, 0.5).unproject(c).sub(c.position), k = -c.position.y / d.y
    return k > 0 && k < 1e4 ? { x: c.position.x + d.x * k, z: c.position.z + d.z * k } : null
  }

  leave() { for (const root of this.roots.values()) this.parts.scene.remove(root); this.roots.clear(); this.forget(); this.dress({ worlds: {} } as Project); this.film.dispose(); this.parts.back() }
}
