/**
 * What moves out there: ships on the lanes, cruisers on station, city traffic, a
 * shipyard ring, the wreckage of two worlds, and now and then something rarer.
 *
 * The Halberd, the yard and the creature are original designs, modelled and textured in
 * Blender by scripts/blender/*.py. The Venator, the Munificent and the ships on the lanes
 * are other people's work, credited in the Display panel and the README.
 * Every model faces +X and is one unit long.
 */
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { WRECKED } from '../data/network.ts'
import type { Planet } from '../types.ts'
import { models } from './assets.ts'
import { MIN_PX, NOISE } from './glsl.ts'
import { seedOf } from './planets.ts'
import { drawn, FLEET, HULLS, roster, type Hull } from './traffic.ts'

type Model = { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }
const NAMES = [...HULLS, 'cruiser', 'yard', 'drifter', 'venator', 'munificent'] as const
type Name = (typeof NAMES)[number]
/** Whose warships stand over a world. Everyone else, the Empire's garrisons and the Hutts among them, flies our own Halberd. */
const HULL = { rep: 'venator', cis: 'munificent' } as const
/** The glow at the mouth of each drive (x, y, z, width, height); and a ship's length against a Venator's 1,137 m. */
const DRIVE: Partial<Record<Name, [number, number, number, number, number][]>> = {
  cruiser: [[-0.53, 0, 0, 0.34, 0.2]],
  venator: [[-0.475, -0.08, -0.055, 0.13, 0.13], [-0.475, -0.08, 0.055, 0.13, 0.13], [-0.41, -0.061, -0.102, 0.1, 0.1], [-0.41, -0.061, 0.102, 0.1, 0.1]],
  munificent: [[-0.42, 0.007, 0, 0.13, 0.13], [-0.35, -0.019, -0.035, 0.08, 0.08], [-0.35, -0.019, 0.035, 0.08, 0.08]],
}
const LENGTH: Partial<Record<Name, number>> = { munificent: 0.73 }
/** Each lane ship's drives: their colour, how wide they glow, and the middle of the nozzles (along, up), against its length. */
const WAKE: Record<Hull, [THREE.Color, number, number, number]> = {
  cr90: [new THREE.Color(1, 0.72, 0.44), 0.42, -0.48, -0.01], hammerhead: [new THREE.Color(1, 0.56, 0.28), 0.44, -0.5, -0.05], gr75: [new THREE.Color(0.5, 0.78, 1), 0.36, -0.4, -0.03],
  u55: [new THREE.Color(0.66, 0.84, 1), 0.42, -0.51, 0], nu: [new THREE.Color(0.34, 0.6, 1), 0.55, -0.34, 0.13],
}
const X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 1, 0)
const ss = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp
/** Held by a fleet, though few live there. */
const GARRISON = new Set(['Exegol', 'Scarif'])
/** Is a fleet likely here? Where a million or more are recorded living, never at a hermit's world. */
const peopled = (p: Planet) => /(m|b|tr)illion|\d,\d{3},\d{3}/i.test(p.population ?? '')
const YARDS = new Set(['Kuat'])
/** How far out along a lane its ships are drawn: about as far as you can make one out. */
const REACH = 5.5
/** Nearer than this a lost world is drawn as its rubble; from further off it is a mark on the map like any other. */
export const WRECK_AT = 130

/** A soft round flash, for arrivals, departures and hits. */
class Flares {
  readonly mesh: THREE.Points
  private a: THREE.BufferAttribute
  private c: THREE.BufferAttribute
  private i = 0
  private life: { t: number; ms: number; size: number }[]
  private mat: THREE.ShaderMaterial
  constructor(private n = 64) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', (this.a = new THREE.BufferAttribute(new Float32Array(n * 3), 3))); g.setAttribute('iCol', (this.c = new THREE.BufferAttribute(new Float32Array(n * 4), 4)))
    this.life = Array.from({ length: n }, () => ({ t: 1, ms: 1, size: 0 }))
    this.mat = new THREE.ShaderMaterial({ uniforms: { uPx: { value: 0.001 }, uDpr: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 iCol; ${MIN_PX} uniform float uDpr; varying vec3 vC; void main(){ vec4 c=modelViewMatrix*vec4(position,1.); vC=iCol.rgb; gl_PointSize=min(iCol.w/pxAt(length(c.xyz)),700.*uDpr); gl_Position=projectionMatrix*c; }`,
      fragmentShader: 'varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.) discard; float f=exp(-r*r*26.)*3.+exp(-r*4.5)*.45*(1.-r)+pow(max(0.,1.-abs(q.y)*22.),2.)*exp(-abs(q.x)*3.5)*.7*(1.-r); gl_FragColor=vec4(vC*f,1.); }' })
    this.mesh = new THREE.Points(g, this.mat)
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 24
  }
  add(p: THREE.Vector3, size: number, color: THREE.Color, ms: number) { const i = (this.i = (this.i + 1) % this.n); this.a.setXYZ(i, p.x, p.y, p.z); this.c.setXYZW(i, color.r, color.g, color.b, size); this.life[i] = { t: 0, ms, size }; this.base[i] = color.clone(); this.a.needsUpdate = true }
  private base: THREE.Color[] = []
  frame(px: number, dpr: number, dt: number) {
    this.mat.uniforms.uPx.value = px; this.mat.uniforms.uDpr.value = dpr
    this.life.forEach((l, i) => { if (l.t >= 1) { this.c.setW(i, 0); return } l.t += (dt * 1000) / l.ms; const f = Math.max(0, 1 - l.t) ** 1.8 * Math.min(1, l.t * 12), b = this.base[i]; this.c.setXYZW(i, b.r * f, b.g * f, b.b * f, l.size * (0.5 + 0.7 * l.t)) })
    this.c.needsUpdate = true
  }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose() }
}

const BLUE = new THREE.Color(0.55, 0.78, 1).multiplyScalar(1.1), CYAN = new THREE.Color(0.35, 0.9, 1), FIRE = new THREE.Color(1, 0.5, 0.2).multiplyScalar(1.8), RED = new THREE.Color(1, 0.2, 0.12)

/** A chain of fragments where a world was. */
function rubble(p: Planet) {
  const ico = new THREE.IcosahedronGeometry(1, 6)
  ico.deleteAttribute('normal'); ico.deleteAttribute('uv')
  const g = mergeVertices(ico), v = new THREE.Vector3(), a = g.attributes.position as THREE.BufferAttribute
  // Faceted by slicing: each plane shears one side off, as rock breaks.
  const cuts = Array.from({ length: 13 }, (_, i) => ({ n: new THREE.Vector3(seedOf(i * 3 + 1) - 0.5, seedOf(i * 5 + 2) - 0.5, seedOf(i * 7 + 3) - 0.5).normalize(), d: 0.45 + 0.4 * seedOf(i * 11 + 4) }))
  for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); for (const c of cuts) { const k = v.dot(c.n) - c.d; if (k > 0) v.addScaledVector(c.n, -k * 0.92) } v.multiplyScalar(1 + 0.05 * Math.sin(v.x * 9 + v.z * 7) + 0.03 * Math.sin(v.y * 21)); a.setXYZ(i, v.x, v.y, v.z) }
  g.computeVertexNormals()
  const mat = new THREE.ShaderMaterial({ uniforms: { uL: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 } },
    vertexShader: 'varying vec3 vN, vO, vP; void main(){ vP=position; vO=position+instanceMatrix[3].xyz*13.; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vN=mat3(modelMatrix*instanceMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform vec3 uL; uniform float uTime; varying vec3 vN, vO, vP; ${NOISE} void main(){ vec3 b=vec3(fbm(vO*3.,5),fbm(vO*3.+9.,5),fbm(vO*3.+23.,5)); vec3 N=normalize(normalize(vN)+b*1.3); float l=max(dot(N,uL),0.), g=fbm(vO*2.2+5.,5), st=.5+.5*sin(vP.y*16.+g*9.); vec3 c=mix(mix(vec3(.16,.14,.13),vec3(.34,.30,.26),g+.5),vec3(.30,.20,.15),st*.4);
      // The broken faces are still warm in their deepest cracks.
      float k=smoothstep(.80,1.05,ridged(vO*2.6+3.,5))*smoothstep(.1,-.3,g); gl_FragColor=vec4(c*(l*1.25+.014)+vec3(1.,.28,.06)*k*(.75+.25*sin(uTime*.7+vO.x))*1.4,1.); }` })
  const n = 260, o = new THREE.InstancedMesh(g, mat, n), q = new THREE.Object3D(), turn = seedOf(p.id) * 6.283
  for (let i = 0; i < n; i++) {
    const h = (k: number) => seedOf(p.id * 17 + i * 9 + k), big = i < 7
    // An arc drawn out along the old orbit, thick where the world used to be.
    const u = big ? (i - 3) * 0.15 + (h(1) - 0.5) * 0.08 : (h(1) + h(2) + h(3) - 1.5) * 1.15, s = big ? 0.055 + 0.075 * h(4) : 0.005 + 0.034 * h(4) ** 4
    q.position.set(u, (h(5) - 0.5) * (big ? 0.12 : 0.30) * (1 - Math.abs(u) * 0.4), u * u * 0.32 + (h(6) - 0.5) * (big ? 0.14 : 0.36)).applyAxisAngle(UP, turn)
    q.rotation.set(h(7) * 6, h(8) * 6, h(4) * 6); q.scale.set(s, s * (0.6 + 0.5 * h(2)), s * (0.7 + 0.4 * h(3))); q.updateMatrix(); o.setMatrixAt(i, q.matrix)
  }
  o.frustumCulled = false
  return o
}

/** Traffic round a city world: hundreds of lights on a few dozen fixed orbits. */
function traffic(r: number, seed: number) {
  const n = 1100, a = new Float32Array(n * 4), b = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) { const lane = Math.floor(seedOf(i + seed) * 26), h = (k: number) => seedOf(lane * 13 + k + seed); a.set([h(1) * 2 - 1, h(2) * 2 - 1, h(3) * 2 - 1, r * (1.05 + 0.34 * h(4) ** 2)], i * 4); b.set([seedOf(i * 3 + 1) * 6.283, (0.05 + 0.07 * h(5)) * (h(6) < 0.5 ? -1 : 1), seedOf(i * 7 + 2), 0], i * 4) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('iA', new THREE.BufferAttribute(a, 4)); g.setAttribute('iB', new THREE.BufferAttribute(b, 4))
  const m = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uFade: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute vec4 iA, iB; uniform float uTime, uDpr; varying vec3 vC; void main(){ vec3 n=normalize(iA.xyz+1e-3), e=normalize(cross(n,vec3(.3,.9,.2))), f=cross(n,e); float a=iB.x+uTime*iB.y; vec3 p=(e*cos(a)+f*sin(a))*iA.w; vC=mix(vec3(1.,.72,.40),vec3(.75,.90,1.),step(.62,iB.z))*(.5+.9*iB.z); gl_PointSize=(1.3+1.3*iB.z*iB.z)*uDpr; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }',
    fragmentShader: 'uniform float uFade; varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vC*(1.-r)*uFade,1.); }' })
  const o = new THREE.Points(g, m)
  o.frustumCulled = false; o.renderOrder = 22
  return o
}

/** One hot point behind each ship on the lanes, never smaller than a spark: from far off, traffic is moving lights. Close to, the nozzles themselves take over. */
function wakes(n: number, color: THREE.Color) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('iSize', new THREE.BufferAttribute(new Float32Array(n), 1))
  const m = new THREE.ShaderMaterial({ uniforms: { uPx: { value: 0.001 }, uDpr: { value: 1 }, uCol: { value: color } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float iSize; ${MIN_PX} uniform float uDpr; varying float vF; void main(){ vec4 c=modelViewMatrix*vec4(position,1.); float s=iSize/pxAt(length(c.xyz)); vF=step(1e-6,iSize)*min(1.,.35+s/(14.*uDpr))*(1.-smoothstep(22.*uDpr,70.*uDpr,s)); gl_PointSize=max(s,4.*uDpr); gl_Position=projectionMatrix*c; }`,
    fragmentShader: 'uniform vec3 uCol; varying float vF; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=length(q); if(r>1.) discard; gl_FragColor=vec4((uCol*exp(-r*r*14.)*1.5+vec3(exp(-r*r*70.))*1.4)*(1.-r)*vF,1.); }' })
  const o = new THREE.Points(g, m)
  o.frustumCulled = false; o.renderOrder = 23; o.userData.own = true
  return o
}

type Ctx = { cam: THREE.PerspectiveCamera; px: number; dpr: number; t: number; dt: number; dist: number; still: boolean; overview: boolean; core: THREE.Vector3 }
type Event = { name: string; t: number; len: number; frame: (s: number, c: Ctx) => void; end: () => void; ships: THREE.Object3D[] }

export class Life {
  readonly group = new THREE.Group()
  on = true
  private models = new Map<Name, Model>()
  private asked = false
  private flares = new Flares()
  /** Lit from here. The scene holds it from the start: shaders are built for a number of lights. */
  readonly sun = new THREE.DirectionalLight(0xfff1dd, 3.4)
  /** The world we are at, and any we are still pulling away from. */
  private stays: { id: number; hub: THREE.Vector3; group: THREE.Group; steps: ((c: Ctx) => void)[]; dress: () => void; gone: boolean }[] = []
  private wrecks: { p: Planet; o: THREE.InstancedMesh }[] = []
  private event: Event | null = null
  private wait = 24
  private swim = { value: 0 }

  constructor() { this.group.add(this.flares.mesh) }

  /** Fetched only once the map is up, so it never holds up the first view. `studio` makes what they reflect, `warm` all else a ship needs to be drawn. */
  async load(studio: () => Promise<void>, warm: (o: THREE.Object3D) => Promise<void>) {
    if (this.asked) return
    this.asked = true
    await studio()
    // One after another. All at once, forty pictures are decoded side by side and the whole machine stutters. Only the next file is fetched meanwhile.
    const left = new Set<Name>(NAMES), pick = () => {
      const n = this.yards && left.has('yard') ? 'yard' : [...left][0]
      if (!n) return null
      left.delete(n)
      const file = fetch(`${models.path}${n}.glb`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer() })
      file.catch(() => {})
      return { n, file }
    }
    for (let now = pick(), next = pick(); now; now = next, next = pick()) { const { n, file } = now; try {
      let found: Model | undefined
      ;(await models.parseAsync(await file, '')).scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const mat = m.material as THREE.MeshStandardMaterial
        // The bake keeps lights at their true colour; their power is added here.
        mat.emissiveIntensity = n === 'drifter' ? 5 : 4.5; mat.envMapIntensity = n === 'yard' ? 2.4 : 0.9; mat.vertexColors = false
        if (mat.map) mat.map.anisotropy = 8
        if (n === 'drifter') this.swimming(mat)
        found = { geo: m.geometry, mat }
      })
      const { geo, mat } = found as unknown as Model
      await warm(n in FLEET || n === 'yard' ? new THREE.InstancedMesh(geo, mat, 1) : new THREE.Mesh(geo, mat))
      this.models.set(n, { geo, mat })
      this.stays.forEach((s) => s.dress())
    } catch (e) { console.warn(`${n} did not load`, e); this.failed.add(n); this.stays.forEach((s) => s.dress()) } }
  }
  private failed = new Set<Name>()
  /** We are at a world ringed with yards: they come first. */
  private yards = false
  /** The warship a side flies; the Halberd stands in for one that did not load. */
  private hull(side: Planet['side']): Name { const n = side ? HULL[side] : 'cruiser'; return this.failed.has(n) ? 'cruiser' : n }

  /** The skirt ripples from nose to tail; the wake trails after it, later and wider. */
  private swimming(mat: THREE.MeshStandardMaterial) {
    mat.onBeforeCompile = (s) => {
      s.uniforms.uSwim = this.swim
      // Painted on in Blender: red is how far out on the skirt, green how far down the wake.
      s.vertexShader = 'uniform float uSwim; attribute vec4 color; varying vec2 vS;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { float hem=color.r, tail=color.g; vS=color.rg;
          float ph=uSwim*2.1+dot(vec3(modelMatrix[3].xyz),vec3(.3)); transformed.y+=hem*.030*sin(ph-transformed.x*15.)+hem*abs(transformed.z)*.16*sin(ph*.5);
          transformed.y+=tail*.075*sin(ph*.8+transformed.x*9.); transformed.z+=tail*.060*sin(ph*.6+transformed.x*7.+1.); }`)
      // Thin flesh, lit through from behind: cold at the edges, with a pulse that runs from nose to tail.
      s.fragmentShader = 'uniform float uSwim; varying vec2 vS;\n' + s.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.33))),diffuseColor.rgb,.45)*vec3(.62,.92,1.16);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.), beat=.55+.45*sin(uSwim*1.5-vS.y*12.-vS.x*2.5); totalEmissiveRadiance+=vec3(.06,.42,.54)*(rim*.5+vS.x*.12*beat)+mix(vec3(.08,.40,.55),vec3(.42,.16,.52),vS.y)*vS.y*.24*beat; }`)
    }
  }

  /** One of each thing made on the spot at a world, for building its shader early. */
  sample() { return new THREE.Group().add(traffic(1, 0), wakes(1, BLUE), new THREE.Sprite(this.drive)) }

  private ship(n: Name, len: number) {
    const m = this.models.get(n)
    if (!m) return null
    const o = new THREE.Mesh(m.geo, m.mat)
    o.scale.setScalar(len * (LENGTH[n] ?? 1)); o.frustumCulled = false
    for (const [x, y, z, w, h] of DRIVE[n] ?? []) { const g = new THREE.Sprite(this.drive); g.position.set(x, y, z); g.scale.set(w, h, 1); g.renderOrder = 23; o.add(g) }
    return o
  }
  /** The bloom of a ship's drives, seen from any side. */
  private drive = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64
    const x = cv.getContext('2d')!, r = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(235,246,255,1)'); r.addColorStop(0.12, 'rgba(150,205,255,.75)'); r.addColorStop(0.4, 'rgba(60,120,255,.16)'); r.addColorStop(1, 'rgba(20,50,160,0)')
    x.fillStyle = r; x.fillRect(0, 0, 64, 64)
    return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), color: new THREE.Color(1.5, 1.6, 1.8), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })
  })()

  /** Rubble stays up all the time, like the worlds round it. */
  setWrecks(list: { p: Planet; x: number; z: number }[]) {
    for (const w of this.wrecks) { this.group.remove(w.o); w.o.geometry.dispose(); (w.o.material as THREE.Material).dispose() }
    this.wrecks = list.map(({ p, x, z }) => { const o = rubble(p); o.position.set(x, 0, z); this.group.add(o); return { p, o } })
  }

  /** Dress the space round the world you are at. */
  visit(p: Planet | null, at: { x: number; z: number; r: number } | null, lanes: number[][], core: THREE.Vector3) {
    // Left behind rather than taken down: it goes once it is too far off to be missed.
    for (const s of this.stays) s.gone = s.id !== p?.id
    this.yards = !!p && YARDS.has(p.name)
    if (!p || !at || this.stays.some((s) => !s.gone)) return
    const g = new THREE.Group(), s = seedOf(p.id), city = p.look ? Math.max(p.look.t === 2 ? 1 : 0, p.look.p[3]) : 0, world = !p.kind || p.kind === 'world', hub = new THREE.Vector3(at.x, 0, at.z), steps: ((c: Ctx) => void)[] = []
    this.group.add(g)

    if (world && city > 0.55 && !WRECKED.has(p.name)) { const o = traffic(at.r, p.id); o.userData.own = true; o.position.copy(hub); g.add(o); steps.push((c) => { const u = (o.material as THREE.ShaderMaterial).uniforms; u.uTime.value = c.t; u.uDpr.value = c.dpr; u.uFade.value = 1 - ss(c.cam.position.distanceTo(hub), 4, 12) }) }

    const paths = lanes.map((l) => { const pts = [hub.clone()]; for (let i = 0; i < l.length; i += 2) pts.push(new THREE.Vector3(l[i], 0, l[i + 1])); return pts.length > 2 ? new THREE.CatmullRomCurve3(pts.filter((_, i) => i === 0 || i === pts.length - 1 || i % 4 === 0), false, 'centripetal') : null }).filter((c): c is THREE.CatmullRomCurve3 => !!c)
    // The same hull always makes the same speed, so none runs up the stern of its like. The small ones are quicker and pass
    // outside the big, and each kind has its own height, so nothing flies through anything else.
    const runs = roster(Math.min(32, paths.length * 7), s).map((h, i) => { const c = paths[i % paths.length], small = FLEET[h] < 50, a = seedOf(i * 7 + p.id), b = seedOf(i * 5 + p.id * 3); return { h, c, len: c.getLength(), v: 0.36 / FLEET[h] ** 0.25, ph: s + i * 0.618, out: Math.floor(i / paths.length) % 2 ? 1 : -1, off: small ? 0.15 + 0.08 * a : 0.08, y: small ? (h === 'nu' ? 1 : -1) * (0.025 + 0.06 * b) : (1 - HULLS.indexOf(h)) * 0.055 } })
    const built = new Set<string>(), once = (k: string, ok: boolean, f: () => void) => { if (ok && !built.has(k)) { built.add(k); f() } }
    const dress = () => {
      // Ships keep to one side of a lane, outbound and inbound, as traffic does.
      for (const h of HULLS) once(h, this.models.has(h) && runs.some((r) => r.h === h), () => {
        const m = this.models.get(h)!, mine = runs.filter((r) => r.h === h), size = drawn(h), [color, glow, aft, rise] = WAKE[h]
        const o = new THREE.InstancedMesh(m.geo, m.mat, mine.length), w = wakes(mine.length, color), at3 = w.geometry.attributes.position, sizes = w.geometry.attributes.iSize, q = new THREE.Object3D(), T = new THREE.Vector3(), side = new THREE.Vector3()
        o.frustumCulled = false; g.add(o, w)
        steps.push((c) => {
          mine.forEach((r, i) => {
            const reach = Math.min(r.len, REACH), u = (((r.ph + (c.t * r.v) / reach) % 1) + 1) % 1
            // Slow by the world and faster the further out, so they gather where you are looking.
            const k = (at.r + (reach - at.r) * (r.out > 0 ? u : 1 - u) ** 1.8) / r.len
            r.c.getPointAt(k, q.position); r.c.getTangentAt(k, T); if (r.out < 0) T.negate()
            q.position.addScaledVector(side.crossVectors(T, UP), r.off); q.position.y += r.y
            q.quaternion.setFromUnitVectors(X, T)
            // They climb out of the world's own space rather than out of its middle.
            const d = q.position.distanceTo(hub), s = size * ss(d, at.r * 1.25, at.r * 1.9) * (1 - ss(d, REACH - 1.5, REACH)); q.scale.setScalar(s); q.updateMatrix(); o.setMatrixAt(i, q.matrix)
            q.position.addScaledVector(T, aft * s); at3.setXYZ(i, q.position.x, q.position.y + rise * s, q.position.z); sizes.setX(i, s * glow)
          })
          o.instanceMatrix.needsUpdate = at3.needsUpdate = sizes.needsUpdate = true
          const f = (w.material as THREE.ShaderMaterial).uniforms; f.uPx.value = c.px; f.uDpr.value = c.dpr
        })
      })
      const hull = this.hull(p.side)
      once('warships', this.models.has(hull) && world && !!p.big && !WRECKED.has(p.name) && (city > 0.55 || GARRISON.has(p.name) || p.side === 'cis' || peopled(p)), () => {
        const n = city > 0.55 ? 3 : s > 0.75 ? 2 : 1
        // On station close in, and on the side you arrive from (the camera stands 1.35 round from the core).
        const front = Math.atan2(core.z - at.z, core.x - at.x) + 1.35
        for (let i = 0; i < n; i++) {
          const o = this.ship(hull, at.r * (0.58 - i * 0.07))!, R = at.r * (1.52 + i * 0.12), a0 = front + (s < 0.6 ? 1 : -1) * (0.66 + i * 0.6)
          g.add(o)
          steps.push((c) => { const a = a0 + c.t * 0.010; o.position.set(at.x + Math.cos(a) * R, at.r * (0.46 - i * 0.30), at.z + Math.sin(a) * R); o.rotation.set(0, -a - Math.PI / 2, 0) })
        }
      })
      once('yard', this.models.has('yard') && YARDS.has(p.name), () => {
        const m = this.models.get('yard')!, n = 24, o = new THREE.InstancedMesh(m.geo, m.mat, n), q = new THREE.Object3D()
        for (let i = 0; i < n; i++) { q.rotation.set(0, (i / n) * Math.PI * 2, 0); q.updateMatrix(); o.setMatrixAt(i, q.matrix) }
        o.position.copy(hub); o.scale.setScalar(at.r * 1.5); o.frustumCulled = false; g.add(o)
        steps.push((c) => o.rotation.set(0.10, c.t * 0.006, 0.05))
      })
    }
    dress()
    this.stays.push({ id: p.id, hub, group: g, steps, dress, gone: false })
  }
  private strike(g: THREE.Group) {
    this.group.remove(g)
    g.traverse((o) => { if (o.userData.own) { (o as THREE.Mesh).geometry.dispose(); ((o as THREE.Mesh).material as THREE.Material).dispose() } if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose() })
  }

  // -- rare things ---------------------------------------------------------------------------

  /** Start one now. Used by the timer, and from the console to look at one. */
  play(name: 'fleet' | 'battle' | 'pod', c: { cam: THREE.PerspectiveCamera; core: THREE.Vector3 }) {
    if (this.event) this.stop()
    const rep = this.hull('rep'), cis = this.hull('cis'), one = Math.random() < 0.5 ? rep : cis
    if (!(name === 'pod' ? ['drifter' as const] : name === 'fleet' ? [one] : [rep, cis]).every((n) => this.models.has(n))) return
    const { cam } = c, F = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), R = X.clone().applyQuaternion(cam.quaternion), U = UP.clone().applyQuaternion(cam.quaternion), dir = name === 'pod' || Math.random() < 0.5 ? 1 : -1
    const spot = (f: number, r: number, u: number) => cam.position.clone().addScaledVector(F, f).addScaledVector(R, r * dir).addScaledVector(U, u)
    const ships: THREE.Object3D[] = [], add = (o: THREE.Object3D | null) => { if (o) { ships.push(o); this.group.add(o) } return o! }
    const end = () => ships.forEach((o) => { this.group.remove(o); if ((o as THREE.InstancedMesh).isInstancedMesh) { (o as THREE.InstancedMesh).geometry.dispose(); ((o as THREE.InstancedMesh).material as THREE.Material).dispose() } })
    if (name === 'fleet') {
      // Three warships of one side drop out of hyperspace, cross the window, and go.
      const A = spot(78, -44, 13), Z = spot(92, 52, 19), way = Z.clone().sub(A).normalize(), q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(way, new THREE.Vector3().crossVectors(new THREE.Vector3().crossVectors(way, U), way).normalize(), new THREE.Vector3().crossVectors(way, U).normalize()))
      const line = [0, 1, 2].map((i) => ({ o: add(this.ship(one, [13, 9.5, 8.5][i])), off: R.clone().multiplyScalar(-dir * i * 9).addScaledVector(U, [0, 5.5, -5][i]).addScaledVector(F, i * 7), at: i * 0.55, in: false, out: false }))
      line.forEach((l) => l.o.quaternion.copy(q))
      this.event = { name, t: 0, len: 15, ships, end, frame: (s) => line.forEach((l) => {
        const k = s - l.at, stay = 11.2, arrive = clamp(k / 0.42, 0, 1), leave = clamp((k - stay) / 0.42, 0, 1), base = l.o.userData.s ??= l.o.scale.x
        l.o.visible = k > 0 && leave < 1
        if (k > 0 && !l.in) { l.in = true; this.flares.add(A.clone().add(l.off).addScaledVector(way, 10), base * 1.5, BLUE, 520) }
        if (leave > 0 && !l.out) { l.out = true; this.flares.add(l.o.position.clone(), base * 1.8, BLUE, 640) }
        const slow = 1 - (1 - arrive) ** 3
        l.o.position.copy(A).add(l.off).addScaledVector(way, 10 + clamp(k, 0, stay) * 4.4 - (1 - slow) * 160 + leave ** 3 * 420)
        // Smeared along its course on the way in and out.
        l.o.scale.set(base * (1 + (1 - slow) * 9 + leave ** 2 * 16), base * (1 - leave * 0.6), base * (1 - leave * 0.6))
      }) }
    } else if (name === 'battle') {
      // Separatists against the Republic, off past the rim, clear of the grid: too distant to follow, near enough to see the light of it.
      const C = new THREE.Vector3(dir * (140 + Math.random() * 8), 6, 88 + Math.random() * 12), sideA: THREE.Vector3[] = [], sideB: THREE.Vector3[] = []
      for (let i = 0; i < 6; i++) { const w = i < 3 ? 1 : -1, o = add(this.ship(w > 0 ? cis : rep, 11 - (i % 3) * 2.2)); o.position.copy(C).add(new THREE.Vector3(w * (13 + (i % 3) * 3), ((i % 3) - 1) * 5, ((i % 3) - 1) * 8)); o.rotation.y = w > 0 ? Math.PI : 0; (w > 0 ? sideA : sideB).push(o.position) }
      const n = 26, bolts = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), n), q = new THREE.Object3D(), D = new THREE.Vector3(), shot = Array.from({ length: n }, () => ({ a: C, b: C, t: 1, v: 1, n: 0 }))
      bolts.frustumCulled = false; bolts.renderOrder = 23; add(bolts)
      for (let i = 0; i < n; i++) bolts.setColorAt(i, (i % 2 ? RED : CYAN).clone().multiplyScalar(3))
      this.event = { name, t: 0, len: 26, ships, end, frame: (s, x) => {
        const heat = ss(s, 0, 2) * (1 - ss(s, 22, 26))
        shot.forEach((b, i) => {
          b.t += x.dt * b.v
          if (b.t >= 1) { if (b.n) this.flares.add(b.b, 2.2 + Math.random() * 4.5, Math.random() < 0.2 ? FIRE : i % 2 ? RED : CYAN, 260 + Math.random() * 300); const f = i % 2 ? sideA : sideB, t = i % 2 ? sideB : sideA; b.a = f[(Math.random() * 3) | 0]; b.b = t[(Math.random() * 3) | 0].clone().add(new THREE.Vector3().randomDirection().multiplyScalar(1.6)); b.t = -Math.random() * 2.2 / Math.max(0.2, heat); b.v = 1.5 + Math.random(); b.n = heat > 0.1 ? 1 : 0 }
          const k = clamp(b.t, 0, 1); D.copy(b.b).sub(b.a); q.position.copy(b.a).addScaledVector(D, k); q.quaternion.setFromUnitVectors(X, D.normalize()); q.scale.set(b.t > 0 && b.n ? 2.6 : 0, 0.22, 0.22); q.updateMatrix(); bolts.setMatrixAt(i, q.matrix)
        })
        bolts.instanceMatrix.needsUpdate = true
      } }
    } else {
      // A pod of Veilbacks, riding the starlight up over the empty west of the map.
      const path = new THREE.CatmullRomCurve3([spot(92, -84, -22), spot(82, -50, -3), spot(78, -29, 11), spot(84, -4, 23), spot(100, 34, 48)]), T = new THREE.Vector3(), M = new THREE.Matrix4(), S = new THREE.Vector3(), N = new THREE.Vector3()
      const pod = Array.from({ length: 6 }, (_, i) => ({ o: add(this.ship('drifter', i ? 7 + 5 * Math.random() : 17)), off: i ? new THREE.Vector3((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 16) : new THREE.Vector3(), lag: i * 0.020 }))
      this.event = { name, t: 0, len: 34, ships, end, frame: (s) => pod.forEach((d) => {
        const u = clamp(s / 34 - d.lag, 0, 1)
        path.getPointAt(u, d.o.position); path.getTangentAt(u, T); d.o.position.add(d.off).addScaledVector(U, Math.sin(s * 0.5 + d.lag * 90) * 0.9)
        N.copy(U).addScaledVector(R, Math.sin(s * 0.33 + d.lag * 60) * 0.35).normalize(); S.crossVectors(T, N).normalize(); N.crossVectors(S, T); d.o.quaternion.setFromRotationMatrix(M.makeBasis(T, N, S))
      }) }
    }
  }
  private stop() { this.event?.end(); this.event = null }

  frame(c: Ctx, focus: { x: number; z: number } | null) {
    // Lit from the core and a little from above, like every world's surface.
    const p = focus ?? { x: 40, z: 60 }, L = new THREE.Vector3(c.core.x - p.x, 0, c.core.z - p.z).normalize().multiplyScalar(0.66).add(new THREE.Vector3(0, 0.7, 0)).normalize()
    this.sun.position.copy(L).multiplyScalar(50); this.sun.target.position.set(0, 0, 0)
    this.swim.value = c.t
    for (const w of this.wrecks) { const u = (w.o.material as THREE.ShaderMaterial).uniforms, d = c.cam.position.distanceTo(w.o.position); w.o.visible = d < WRECK_AT; if (!w.o.visible) continue; u.uL.value.set(c.core.x - w.o.position.x, 0, c.core.z - w.o.position.z).normalize().multiplyScalar(0.66).add(UP.clone().multiplyScalar(0.7)).normalize(); u.uTime.value = c.t; w.o.scale.setScalar(Math.max(1, c.px * d * 9)); w.o.rotation.y = c.t * 0.004 }
    this.stays = this.stays.filter((s) => { const d = c.cam.position.distanceTo(s.hub), far = d > 26; if (s.gone && far) { this.strike(s.group); return false } s.group.visible = this.on && !far; if (s.group.visible) for (const f of s.steps) f(c); return true })
    if (this.event) { this.event.t += c.dt; if (this.event.t > this.event.len || !this.on || c.dist < 40) this.stop(); else this.event.frame(this.event.t, c) }
    else if (c.overview && this.on && !c.still) { this.wait -= c.dt; if (this.wait < 0) { this.wait = 95 + Math.random() * 90; const all = ['fleet', 'pod', 'battle'] as const; this.play(all[(this.turn = (this.turn + 1 + ((Math.random() * 2) | 0)) % 3)], c) } }
    this.flares.frame(c.px, c.dpr, c.dt)
  }
  private turn = 2
  get playing() { return !!this.event }
  /** Where the big passers-by are, so names are not printed across them. */
  get crowd() { return this.event && this.event.name !== 'battle' ? this.event.ships.filter((s) => s.visible) : [] }

  dispose() { this.stays.forEach((s) => this.strike(s.group)); this.stop(); this.setWrecks([]); this.flares.dispose(); this.drive.map?.dispose(); this.drive.dispose(); for (const m of this.models.values()) { m.geo.dispose(); m.mat.map?.dispose(); m.mat.dispose() } }
}
