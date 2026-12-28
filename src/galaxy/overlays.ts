/**
 * What the map draws on the galaxy: grid, borders, region names, hyperlanes, and
 * the printed plate itself for checking them against.
 *
 * Everything lies in the galactic plane (y = 0) at the coordinates the plate prints
 * it, drawn as ribbons with a floor in screen pixels: a line from across the galaxy,
 * a road of light from beside a planet.
 */
import * as THREE from 'three'
import type { Lanes, RegionShape } from '../types.ts'
import { colorOf, shortName } from '../regions.ts'
import { picture, send } from './assets.ts'
import { MIN_PX } from './glsl.ts'

export type Plate = { image: string; sizeX: number; sizeZ: number; offsetX: number; offsetZ: number; grid: { columns: number; rows: number; firstColumn: string; firstRow: number } }
export type GridMeta = {
  unit: number; cx: number; cy: number; firstColumn: string; firstRow: number
  /** Survey column index of the plate's first column: X=0 is C, so this is -2. */
  colShift: number
  centre: [number, number]; plate: Plate; unknown: [number, number]
}

/** Scene x of the rule left of column A, and z of the rule above row 1. */
const gridOrigin = (m: GridMeta) => ({ x0: (m.colShift - m.cx) * m.unit, z0: (m.firstRow - m.cy) * m.unit })
/** "R-16" for a point on the disc, or null off the printed grid. */
export function cellAt(m: GridMeta, x: number, z: number): string | null {
  const o = gridOrigin(m), c = Math.floor((x - o.x0) / m.unit), r = Math.floor((z - o.z0) / m.unit)
  return c < 0 || r < 0 || c >= m.plate.grid.columns || r >= m.plate.grid.rows ? null : `${String.fromCharCode(65 + c)}-${r + m.firstRow}`
}

// -- ribbons ----------------------------------------------------------------------

type Ribbon = { pts: number[]; color: string; width: number; px: number; gain: number; phase?: number; closed?: boolean; /** One-sided band of this width, for the glow inside a border. */ inset?: number; id?: number }

const RIB_V = /* glsl */ `
attribute vec4 iCol; attribute vec4 iDir, iW; ${MIN_PX}
varying float vS, vA, vG, vId; varying vec3 vC;
void main(){
  float dist=length((viewMatrix*vec4(position,1.)).xyz), pxw=pxAt(dist), s=iDir.w;
  vec3 n=vec3(-iDir.z,0.,iDir.x), p=position+n*(iW.w>0.?max(s,0.)*iW.w:s*max(iW.x,iW.y*pxw));
  vS=s; vA=iDir.y; vG=iW.z*smoothstep(1.1,4.5,dist); vC=iCol.rgb; vId=iCol.a; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`
const RIB_F = /* glsl */ `
uniform float uTime, uFlow, uOpacity, uReveal; uniform vec2 uHi; varying float vS, vA, vG, vId; varying vec3 vC;
void main(){
  if(vA>uReveal) discard;
  #ifdef INSET
    vec3 col=vC*pow(1.-clamp(vS,0.,1.),2.4)*.5;
  #else
    float x=abs(vS), core=smoothstep(.36,.10,x); vec3 col=vC*(core+exp(-x*x*7.)*.42*(1.-x))+vec3(.5)*vC*core;
    // Ships in hyperspace: a bright head and a long tail.
    if(uFlow>0.){ float f=fract(vA*.045-uTime*.16*uFlow), g=fract(vA*.0275+.37-uTime*.11*uFlow); col+=(vC+.35)*(pow(f,14.)+.7*pow(g,20.))*(core*2.3+exp(-x*x*9.)*.5); }
  #endif
  // The end being drawn burns brighter than the line behind it.
  col*=1.+3.*exp(-(uReveal-vA)*.55);
  gl_FragColor=vec4(col*vG*uOpacity*mix(1.,abs(vId-uHi.x)<.5?1.9:.10,uHi.y),1.);
}`

/** Many polylines merged into one draw. */
export class Ribbons {
  readonly mesh: THREE.Mesh
  readonly u = { uPx: { value: 0.001 }, uTime: { value: 0 }, uFlow: { value: 0 }, uOpacity: { value: 1 }, uReveal: { value: 1e9 }, uHi: { value: new THREE.Vector2(-1, 0) } }
  /** Length of the longest line, scene units. */
  length = 0

  constructor(list: Ribbon[], order: number, flow = 0) {
    const total = list.reduce((n, r) => n + r.pts.length / 2 + (r.closed ? 1 : 0), 0)
    const pos = new Float32Array(total * 6), col = new Float32Array(total * 8), dir = new Float32Array(total * 8), wid = new Float32Array(total * 8), idx: number[] = [], c = new THREE.Color()
    let v = 0
    for (const r of list) {
      const m = r.pts.length / 2, count = m + (r.closed ? 1 : 0)
      const at = (i: number) => { const k = r.closed ? (i + m * 2) % m : Math.max(0, Math.min(m - 1, i)); return [r.pts[k * 2], r.pts[k * 2 + 1]] }
      c.set(r.color)
      let along = (r.phase ?? 0) * 60
      for (let i = 0; i < count; i++) {
        // A wide band needs a steadier normal than a line, or it fans out at every kink.
        const k = r.inset ? 14 : 1, [x, z] = at(i), [ax, az] = at(i - k), [bx, bz] = at(i + k), l = Math.hypot(bx - ax, bz - az) || 1
        if (i) { const [qx, qz] = at(i - 1); along += Math.hypot(x - qx, z - qz) }
        for (const s of [-1, 1]) {
          pos.set([x, 0, z], v * 3); col.set([c.r, c.g, c.b, r.id ?? -9], v * 4)
          dir.set([(bx - ax) / l, along, (bz - az) / l, s], v * 4); wid.set([r.width, r.px, r.gain, r.inset ?? 0], v * 4)
          v++
        }
        if (i) idx.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2)
      }
      this.length = Math.max(this.length, along)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('iCol', new THREE.BufferAttribute(col, 4))
    g.setAttribute('iDir', new THREE.BufferAttribute(dir, 4))
    g.setAttribute('iW', new THREE.BufferAttribute(wid, 4))
    g.setIndex(idx)
    this.u.uFlow.value = flow
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: RIB_V, fragmentShader: RIB_F, uniforms: this.u, defines: list[0]?.inset ? { INSET: 1 } : {}, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
  }

  frame(px: number, t: number) { this.u.uPx.value = px; this.u.uTime.value = t }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose() }
}

/** The whole traced network. Trunks are the lanes the plate prints thick. */
export const buildLanes = (l: Lanes, flow: number) =>
  new Ribbons(l.lanes.map((r, i) => ({ pts: r.pts, color: r.trunk ? '#cfe8ff' : '#7cc4ff', width: r.trunk ? 0.13 : 0.06, px: r.trunk ? 2.5 : 1.45, gain: r.trunk ? 0.62 : 0.34, phase: (i * 0.618) % 1 })), 5, flow)
/** One named route, lit up over the network. */
export const buildRoute = (pts: number[], flow: number) => new Ribbons([{ pts, color: '#ffd21f', width: 0.2, px: 3.6, gain: 1.05 }], 8, flow * 1.6)

export function buildBorders(shapes: RegionShape[]) {
  const area = (p: number[]) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return a }
  const flip = (p: number[]) => { const o: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]); return o }
  // Wind every border the same way, so "inwards" is the same side of every ribbon.
  const list = shapes.map((s, id) => ({ id, color: colorOf(s.name), pts: area(s.ring) > 0 ? s.ring : flip(s.ring), small: Math.abs(area(s.ring)) < 3000, closed: true }))
  return {
    lines: new Ribbons(list.map((s) => ({ ...s, width: 0.12, px: 2.1, gain: 0.6 })), 3),
    glow: new Ribbons(list.map((s) => ({ ...s, width: 0, px: 0, gain: s.small ? 0.42 : 0.3, inset: s.small ? 2.2 : 5.5 })), 2),
  }
}

// -- grid ---------------------------------------------------------------------------

export class Grid {
  readonly mesh: THREE.Mesh
  /** Where the column letters and row numbers go, at both ends of each. */
  readonly marks: { t: string; x: number; z: number }[] = []
  private cell = { value: new THREE.Vector2(-9, -9) }
  private fade = { value: 1 }

  /** The printed grid is exact; past its border the rules carry on for two squares and fade. */
  constructor(m: GridMeta) {
    const { x0, z0 } = gridOrigin(m), { columns: C, rows: R } = m.plate.grid, U = m.unit
    for (let c = 0; c < C; c++) for (const z of [z0 - 3.2, z0 + R * U + 3.2]) this.marks.push({ t: String.fromCharCode(65 + c), x: x0 + (c + 0.5) * U, z })
    for (let r = 0; r < R; r++) for (const x of [x0 - 3.6, x0 + C * U + 3.6]) this.marks.push({ t: String(r + m.firstRow), x, z: z0 + (r + 0.5) * U })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry((C + 4) * U, (R + 4) * U).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uFade: this.fade, uCell: this.cell, uDim: { value: new THREE.Vector2(C, R) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'uniform vec2 uDim; varying vec2 g; void main(){ g=vec2(uv.x,1.-uv.y)*(uDim+4.)-2.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `uniform vec2 uCell, uDim; uniform float uFade; varying vec2 g;
        void main(){
          vec2 w=fwidth(g), e=min(fract(g),1.-fract(g)), d=e/w, m=abs(min(g,uDim-g))/w, past=max(-g,g-uDim); float out1=max(past.x,past.y), on=1.-step(.03,out1);
          float line=max(smoothstep(1.1,.2,d.x),smoothstep(1.1,.2,d.y)), edge=on*max(smoothstep(2.,.6,m.x),smoothstep(2.,.6,m.y));
          // Short bright ticks at every crossing, like a targeting scope's reticle.
          float tick=step(max(e.x,e.y),.045)*line, here=all(equal(floor(g),uCell))?1.:0.;
          gl_FragColor=vec4(vec3(.42,.60,.80)*(line*.085+edge*.22+tick*.42)+vec3(1.,.80,.22)*here*(.018+.13*smoothstep(.06,.0,min(e.x,e.y))),1.); gl_FragColor.rgb*=uFade*(on+(1.-on)*.75*pow(clamp(1.-out1/1.9,0.,1.),1.6));
        }`,
    }))
    this.mesh.position.set(x0 + (C * U) / 2, -0.02, z0 + (R * U) / 2)
    this.mesh.renderOrder = 1
  }

  /** Rules are for the chart; beside a planet they are scratches on the lens. */
  frame(dist: number, k: number) { this.fade.value = THREE.MathUtils.smoothstep(dist, 4, 26) * k; this.mesh.visible = this.fade.value > 0.004 }
  hover(cell: string | null) { this.cell.value.set(cell ? cell.charCodeAt(0) - 65 : -9, cell ? +cell.slice(2) - 1 : -9) }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose() }
}

// -- region names, laid flat on the disc --------------------------------------------

function nameTexture(text: string) {
  const H = 160, cv = document.createElement('canvas'), x = cv.getContext('2d')!, font = `400 ${H * 0.86}px "Sofia Sans Extra Condensed", sans-serif`, gap = H * 0.36
  x.font = font
  const chars = [...text.toUpperCase()], widths = chars.map((c) => x.measureText(c).width + gap)
  cv.width = Math.ceil(widths.reduce((a, b) => a + b, 24 - gap)); cv.height = H
  x.font = font; x.fillStyle = '#fff'; x.textBaseline = 'middle'
  let px = 12
  chars.forEach((c, i) => { x.fillText(c, px, H / 2); px += widths[i] })
  const t = new THREE.CanvasTexture(cv)
  t.anisotropy = 8
  return { t, aspect: cv.width / H }
}
/** Letter height, scene units. */
const NAME_SIZE: Record<string, number> = { 'Deep Core': 4.4, 'Hutt Space': 3.2, 'Bothan Space': 1.7, 'Corporate Sector': 1.7 }

export class RegionNames {
  readonly group = new THREE.Group()
  private mats: THREE.MeshBasicMaterial[] = []
  private of: string[] = []

  constructor(shapes: RegionShape[], m: GridMeta) {
    // The enclaves and the Deep Core sit straight where the plate prints them. The shells
    // bend round the core, just west of south, midway across the band each one names.
    const [cx, cz] = m.centre, a = Math.PI * 0.56, edge = (s: RegionShape) => {
      let r = 0
      for (let i = 0, j = s.ring.length - 2; i < s.ring.length; j = i, i += 2) {
        const ax = s.ring[j] - cx, az = s.ring[j + 1] - cz, bx = s.ring[i] - cx - ax, bz = s.ring[i + 1] - cz - az, k = bx * Math.sin(a) - bz * Math.cos(a)
        const t = (ax * Math.sin(a) - az * Math.cos(a)) / -k, d = (ax + bx * t) * Math.cos(a) + (az + bz * t) * Math.sin(a)
        if (t >= 0 && t <= 1 && d > r) r = d
      }
      return r
    }
    const shells = shapes.filter((s) => !/Space|Sector/.test(s.name)).map((s) => ({ s, r: edge(s) })).sort((p, q) => p.r - q.r)
    shells.forEach(({ s, r }, i) => { if (i) { const mid = (r + shells[i - 1].r) / 2; this.add(s.name, [cx + Math.cos(a) * mid, cz + Math.sin(a) * mid], Math.min(6.5, (r - shells[i - 1].r) * 0.42), m.centre) } })
    for (const s of shapes) if (/Space|Sector|Deep/.test(s.name)) this.add(s.name, s.label, NAME_SIZE[s.name] ?? 4, null)
    this.add('Unknown Regions', m.unknown, 5.2, null)
  }

  private add(name: string, [x, z]: [number, number], size: number, about: [number, number] | null) {
    const { t, aspect } = nameTexture(shortName(name)), W = size * aspect, g = new THREE.PlaneGeometry(1, 1, 40, 1), p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i)
      if (!about) { p.setXYZ(i, x + u * W, 0.03, z - v * size); continue }
      // Above the core the arc runs with the bearing, below it against, so the name
      // always reads left to right with its feet towards the viewer.
      const dx = x - about[0], dz = z - about[1], r = Math.hypot(dx, dz), up = dz < 0 ? 1 : -1, a = Math.atan2(dz, dx) + (up * u * W) / r, rr = r + up * v * size
      p.setXYZ(i, about[0] + Math.cos(a) * rr, 0.03, about[1] + Math.sin(a) * rr)
    }
    const mat = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(colorOf(name)).lerp(new THREE.Color('#fff'), 0.25), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending })
    const o = new THREE.Mesh(g, mat)
    o.renderOrder = 4
    this.mats.push(mat)
    this.of.push(name)
    this.group.add(o)
  }

  /** Names belong to the overview; up close they would be a wall of glow. */
  frame(dist: number, k: number, hi: string | null, dim: number) {
    const o = 0.85 * k * THREE.MathUtils.smoothstep(dist, 34, 110)
    this.mats.forEach((m, i) => { m.opacity = o * (this.of[i] === hi ? 1 + dim * 0.2 : 1 - dim * 0.85); m.visible = m.opacity > 0.01 })
  }
  dispose() { for (const c of this.group.children) (c as THREE.Mesh).geometry.dispose(); for (const m of this.mats) { m.map?.dispose(); m.dispose() } }
}

// -- the printed plate ----------------------------------------------------------------

/** The source image, brought in and taken off with a wipe across the galaxy. */
export function buildPlate(p: Plate, r: THREE.WebGLRenderer, turn: () => Promise<boolean>) {
  const u = { map: { value: null as THREE.Texture | null }, uWipe: { value: 0 }, uOpacity: { value: 0.6 } }
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform sampler2D map; uniform float uWipe, uOpacity; varying vec2 vUv; void main(){ float e=uWipe*1.12-.06, k=smoothstep(e+.05,e-.05,vUv.x), edge=exp(-pow((vUv.x-e)*46.,2.))*step(.001,uWipe)*step(uWipe,.999); gl_FragColor=vec4(texture2D(map,vUv).rgb+edge*vec3(.5,.7,1.),k*uOpacity); }',
  })
  const object = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat)
  object.visible = false
  object.scale.set(p.sizeX, 1, p.sizeZ)
  object.position.set(p.offsetX, -0.04, p.offsetZ)
  let asked = false
  return {
    object, u,
    /** Its picture is in: the wipe waits for that. */
    get ready() { return !!u.map.value },
    /** 0 off, 1 fully across. The image is only fetched the first time someone asks. */
    frame(k: number) {
      u.uWipe.value = k
      object.visible = k > 0.001 && !!u.map.value
    },
    load() {
      if (asked) return
      asked = true
      picture(p.image, true).then(async ({ t }) => { t.anisotropy = 16; await send(r, t, turn); u.map.value = t }).catch((e) => { asked = false; console.warn('the source map did not load', e) })
    },
    dispose() { object.geometry.dispose(); u.map.value?.dispose(); mat.dispose() },
  }
}
