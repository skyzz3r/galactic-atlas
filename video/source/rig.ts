// The studio: the real map on a clock of our own, layers over it, true motion blur, frames out.
import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import * as opentype from 'three/examples/jsm/libs/opentype.module.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { Galaxy } from '@/galaxy/scene.ts'

export const W = 1920, H = 1080
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
/** How far t has come from a to b, 0..1. */
export const at = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
export const out = (k: number, p = 4) => 1 - (1 - k) ** p
export const inn = (k: number, p = 3) => k ** p
export const both = (k: number, p = 3) => (k < 0.5 ? 2 ** (p - 1) * k ** p : 1 - (-2 * k + 2) ** p / 2)
export const soft = (k: number) => k * k * (3 - 2 * k)
/** Lands a little past its place and settles, as a thing with weight does. */
export const land = (k: number, over = 0.9) => 1 + (over + 1) * (k - 1) ** 3 + over * (k - 1) ** 2
export const mixV = (a: THREE.Vector3, b: THREE.Vector3, k: number) => a.clone().lerp(b, k)
export const rnd = (i: number) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

let V: number | null = null
const real = performance.now.bind(performance)
performance.now = () => V ?? real()

const json = (f: string) => fetch(`/data/${f}.json`).then((r) => r.json())
export const [planets, lanes, meta, regions] = await Promise.all(['planets', 'lanes', 'meta', 'regions'].map(json))
export const world = (n: string) => planets.find((p: any) => p.name === n)
// What the film touches is private to the map's own code, hence `any`.
export const g: any = new Galaxy({ canvas: document.getElementById('c') as HTMLCanvasElement, overlay: document.getElementById('o')!, planets, lanes, regions, meta, onPick() {}, onCell() {}, onNear() {}, ways: () => [] } as any)
await g.built
export const r: THREE.WebGLRenderer = g.renderer
// The ships come once the map is up; wait for the ones the film flies.
for (let i = 0; i < 300 && !['gr75', 'cruiser', 'venator', 'munificent', 'cr90'].every((n) => g.life.models.has(n)); i++) await new Promise((k) => setTimeout(k, 200))
g.running = false
for (const f of ['project', 'hover', 'drawLabels', 'drawMarks', 'drawReticle', 'drawFar', 'drawExits', 'govern']) g[f] = () => {}
r.debug.checkShaderErrors = true

// -- light on demand: every planet shader can take its sun from us -------------------
export const uSun = { value: new THREE.Vector4(0, 1, 0, 0) }
export function sunlit(b: any) {
  for (const m of b.mats) { m.uniforms.uSun = uSun; m.vertexShader = m.vertexShader.replace('void main(){', 'uniform vec4 uSun;\nvoid main(){').replace('float seed=iB.w; vec3 ax', 'if(uSun.w>0.) vL=normalize(mix(vL,uSun.xyz,uSun.w)); float seed=iB.w; vec3 ax'); m.needsUpdate = true }
  return b
}
sunlit(g.batch)

// -- layers over the picture: one unit is one pixel at z 0, middle is 0,0 -----------------
export const hud = new THREE.Scene()
export const EYE = H / 2 / Math.tan((15 * Math.PI) / 180)
export const hudCam = new THREE.PerspectiveCamera(30, W / H, 10, 12000)
hudCam.position.z = EYE
r.localClippingEnabled = true
/** Where a point of the map is on the picture, in those pixels; z is how far off it is. */
export const where = (v: THREE.Vector3) => { const q = v.clone().project(g.camera); return new THREE.Vector3(q.x * W / 2, q.y * H / 2, q.z < 1 ? g.camera.position.distanceTo(v) : -1) }

// -- type -------------------------------------------------------------------------------------
const FONTS: Record<string, any> = {}
await Promise.all(['heavy', 'extra-bold', 'regular'].map(async (n) => { FONTS[n] = (opentype as any).parse(await (await fetch(`/fonts/serif-gothic-${n}.woff`)).arrayBuffer()) }))
await Promise.all(['800 20px SG', '700 20px SG', '400 20px SG', '600 20px LF', '700 20px SS'].map((f) => document.fonts.load(f)))
const shapeCache = new Map<string, THREE.Shape[]>(), geoCache = new Map<string, THREE.BufferGeometry>()
function shapes(font: string, ch: string) {
  const key = font + ch; let s = shapeCache.get(key)
  if (!s) {
    const p = new THREE.ShapePath() as any; p.userData = { style: { fillRule: 'nonzero' } }
    for (const c of FONTS[font].charToGlyph(ch).getPath(0, 0, 1).commands) { if (c.type === 'M') p.moveTo(c.x, -c.y); else if (c.type === 'L') p.lineTo(c.x, -c.y); else if (c.type === 'Q') p.quadraticCurveTo(c.x1, -c.y1, c.x, -c.y); else if (c.type === 'C') p.bezierCurveTo(c.x1, -c.y1, c.x2, -c.y2, c.x, -c.y) }
    shapeCache.set(key, (s = SVGLoader.createShapes(p)))
  }
  return s
}
export type Letter = { o: THREE.Mesh; m: any; x: number; w: number; ch: string; word: number }
export type Say = { g: THREE.Group; letters: Letter[]; width: number; size: number }
/** Words as separate letters, each with a material of its own. Real outlines, so any size is sharp. */
export function say(text: string, size: number, o: { font?: string; color?: string | number; track?: number; align?: 'l' | 'c' | 'r'; depth?: number; bevel?: number; mat?: THREE.Material } = {}): Say {
  const font = o.font ?? 'heavy', F = FONTS[font], group = new THREE.Group(), letters: Letter[] = []; let x = 0, word = 0
  ;[...text].forEach((ch, i) => {
    const gl = F.charToGlyph(ch), next = text[i + 1] && F.charToGlyph(text[i + 1]), w = (gl.advanceWidth + (next ? F.getKerningValue(gl, next) : 0)) / F.unitsPerEm + (o.track ?? 0)
    if (ch === ' ') { word++; x += w; return }
    const key = [font, ch, o.depth ?? 0, o.bevel ?? 0].join(); let geo = geoCache.get(key)
    if (!geo) geoCache.set(key, (geo = o.depth ? new THREE.ExtrudeGeometry(shapes(font, ch), { depth: o.depth, bevelEnabled: !!o.bevel, bevelThickness: o.bevel ?? 0, bevelSize: (o.bevel ?? 0) * 0.8, bevelOffset: -(o.bevel ?? 0) * 0.8, bevelSegments: 5, curveSegments: 14 }) : new THREE.ShapeGeometry(shapes(font, ch), 18)))
    const m: any = o.mat ? o.mat.clone() : new THREE.MeshBasicMaterial({ color: o.color ?? '#fff3dc', transparent: true, toneMapped: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide }), mesh = new THREE.Mesh(geo, m)
    // Its middle is its own origin, so a letter turns and grows about itself.
    const c = w / 2; mesh.scale.setScalar(size); const hold = new THREE.Group(); hold.position.x = (x + c) * size; mesh.position.x = -c * size; hold.add(mesh); group.add(hold)
    letters.push({ o: hold as any, m, x: (x + c) * size, w: w * size, ch, word }); x += w
  })
  const width = x * size, off = o.align === 'c' ? -width / 2 : o.align === 'r' ? -width : 0
  for (const l of letters) { l.x += off; l.o.position.x = l.x }
  return { g: group, letters, width, size }
}

// -- pictures ---------------------------------------------------------------------------------
const tl = new THREE.TextureLoader()
export async function pic(url: string) { const t = await tl.loadAsync(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t }
export function card(t: THREE.Texture, w: number, h: number, o: THREE.MeshBasicMaterialParameters = {}) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...o })); return m as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }
/** A small line of text as a picture: labels, figures. Drawn at three times its size. */
export function note(lines: { text: string; font: string; color: string; y: number; track?: number }[], w: number, h: number, align: CanvasTextAlign = 'left', shadow = true) {
  const c = document.createElement('canvas'), K = 3; c.width = w * K; c.height = h * K
  const x = c.getContext('2d')!; x.scale(K, K); x.textAlign = align; x.textBaseline = 'alphabetic'
  for (const l of lines) { x.font = l.font; x.fillStyle = l.color; (x as any).letterSpacing = (l.track ?? 0) + 'px'; if (shadow) { x.shadowColor = 'rgba(0,3,10,.9)'; x.shadowBlur = 10 * K } x.fillText(l.text, align === 'center' ? w / 2 : align === 'right' ? w - 6 : 6, l.y); if (shadow) x.fillText(l.text, align === 'center' ? w / 2 : align === 'right' ? w - 6 : 6, l.y) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16
  return card(t, w, h)
}

// -- the shutter --------------------------------------------------------------------------------
const grab = new THREE.FramebufferTexture(W, H); grab.minFilter = grab.magFilter = THREE.LinearFilter
const sum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false }), last = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false })
const quadV = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
const add = new THREE.ShaderMaterial({ vertexShader: quadV, fragmentShader: 'uniform sampler2D t; uniform float k; varying vec2 vUv; void main(){ gl_FragColor=vec4(pow(texture2D(t,vUv).rgb,vec3(2.2))*k,1.); }', uniforms: { t: { value: grab }, k: { value: 1 } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, depthWrite: false })
export const grade = { uFade: { value: 1 }, uT: { value: 0 }, uWhite: { value: 0 } }
const fin = new THREE.ShaderMaterial({ vertexShader: quadV, uniforms: { t: { value: sum.texture }, ...grade }, depthTest: false, depthWrite: false,
  fragmentShader: `uniform sampler2D t; uniform float uFade,uT,uWhite; varying vec2 vUv; float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){ vec3 c=pow(texture2D(t,vUv).rgb,vec3(1./2.2)); c=mix(c,vec3(1.,.97,.90),uWhite)*uFade; vec2 o=floor(vec2(fract(uT*7.13)*977.,fract(uT*3.71)*613.)); c+=(h(gl_FragCoord.xy+o)+h(gl_FragCoord.yx+o.yx+311.)-1.)*.0095; gl_FragColor=vec4(c,1.); }` })
const quad = new FullScreenQuad()
let jx = 0, jy = 0
for (const cam of [g.camera, hudCam]) { const set = cam.setViewOffset.bind(cam); cam.setViewOffset = (w: number, h: number, x: number, y: number, a: number, b: number) => set(w, h, x + jx, y + jy, a, b) }
/** The map as it was just drawn, for a screen within the picture. */
export const screen = new THREE.FramebufferTexture(W, H); screen.minFilter = screen.magFilter = THREE.LinearFilter; (screen as any).colorSpace = THREE.NoColorSpace
export const show = { map: true, screen: false }
/** a: how wide the lens is open, map units; f: how far off things are sharp. */
export const lens = { a: 0, f: 100 }
const LX = new THREE.Vector3(), LY = new THREE.Vector3(), LZ = new THREE.Vector3()

let pose: (t: number) => void = () => {}
export const film = (f: (t: number) => void) => { pose = f }
const halton = (i: number, b: number) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b) } return x }

/** One picture: n moments within the time the shutter is open, each from a hair to one side, added up as light. */
export function shoot(t: number, n: number, open: number) {
  r.setRenderTarget(sum); r.setClearColor(0, 1); r.clear(); r.setClearColor(0x010205, 1)
  for (let i = 0; i < n; i++) {
    const s = t + ((i + 0.5) / n - 0.5) * open
    jx = halton(i + 1, 2) - 0.5; jy = halton(i + 1, 3) - 0.5
    V = 1e6 + s * 1000; g.time = 40 + s; g.fading = false
    pose(s)
    if (lens.a > 0) { const q = Math.sqrt((i + 0.5) / n) * lens.a, an = i * 2.39996, ox = Math.cos(an) * q, oy = Math.sin(an) * q, K = H / 2 / Math.tan((g.fx.fov * Math.PI) / 360) / lens.f
      g.camera.matrixWorld.extractBasis(LX, LY, LZ); g.camera.position.addScaledVector(LX, ox).addScaledVector(LY, oy); jx -= ox * K; jy += oy * K }
    if (show.map) g.frame(0); else { r.setRenderTarget(null); r.clear() }
    if (show.screen) r.copyFramebufferToTexture(screen)
    jx = halton(i + 1, 2) - 0.5; jy = halton(i + 1, 3) - 0.5; hudCam.setViewOffset(W, H, 0, 0, W, H); hudCam.updateMatrixWorld()
    r.setRenderTarget(null); r.autoClear = false; r.clearDepth(); r.render(hud, hudCam)
    r.copyFramebufferToTexture(grab)
    add.uniforms.k.value = 1 / n; quad.material = add; r.setRenderTarget(sum); quad.render(r); r.autoClear = true
  }
  grade.uT.value = t; quad.material = fin; r.setRenderTarget(last); quad.render(r); r.setRenderTarget(null)
}
export async function pixels() { const a = new Uint8Array(W * H * 4); await r.readRenderTargetPixelsAsync(last, 0, 0, W, H, a); return a }
export async function still(t: number, n = 8, open = 1 / 90, w = W, q = 0.86) {
  shoot(t, 1, 0); shoot(t, n, open); const a = await pixels(), c = new OffscreenCanvas(W, H), x = c.getContext('2d')!, im = x.createImageData(W, H)
  for (let y = 0; y < H; y++) im.data.set(a.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4)
  x.putImageData(im, 0, 0); const h = Math.round((w * H) / W), d = new OffscreenCanvas(w, h), y = d.getContext('2d')!; y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, w, h)
  const b = new Uint8Array(await (await d.convertToBlob({ type: 'image/jpeg', quality: q })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s)
}
/** Sends one picture; tries again when the computer was too busy to take it. */
async function send(url: string, body: Uint8Array<ArrayBuffer>) {
  for (let k = 0; ; k++) try { const a = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(12000) }); if (a.ok) return; throw new Error(`frame refused: ${a.status}`) } catch (e) { if (k === 20) throw e; console.warn(url, k, String(e)); await new Promise((w) => setTimeout(w, 500)) }
}
export async function roll(name: string, a: number, b: number, fps: number, n: (t: number) => number, open: number, crf = 15) {
  await fetch(`/begin?name=${name}&w=${W}&h=${H}&fps=${fps}&crf=${crf}`)
  shoot(a, 2, 0)  // lets the map settle its view before the first picture counts
  const t0 = real(), all = Math.round((b - a) * fps); let sent: Promise<unknown> = Promise.resolve()
  for (let i = 0; i < all; i++) { const t = a + i / fps; shoot(t, n(t), open / fps); const px = await pixels(); await sent; sent = send(`/frame?name=${name}&i=${i}`, px); (window as any).at = `${i + 1}/${all} ${((real() - t0) / 1000).toFixed(0)}s` }
  await sent; return (await (await fetch(`/end?name=${name}`)).text()) + ` ${all} frames in ${((real() - t0) / 1000).toFixed(1)} s`
}
