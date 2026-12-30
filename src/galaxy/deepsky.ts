/**
 * The galaxy itself: a volume of light and dust, the stars in it, the nebulae the
 * plate marks, and the stations.
 *
 * scripts/bake-galaxy.mjs bakes what the disc looks like from above. Here that map
 * is given thickness and marched through, so tilting the camera shows a bulge, a
 * thin disc and dust in silhouette instead of a picture lying on a table.
 */
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Planet } from '../types.ts'
import { models, picture, send } from './assets.ts'
import { dice } from './dice.ts'
import { MIN_PX, NOISE } from './glsl.ts'
import { seedOf } from './planets.ts'
import type { Ask } from './scatter.ts'
import type { Bake } from './sky.ts'

const HALF = 125 // must match scripts/bake-galaxy.mjs

// -- the volume -----------------------------------------------------------------

/** Noise worked out once, 32 cells a side and repeating: reading it back is ten times cheaper than the sums. */
const CELLS = 32, TEXELS = 128
function noiseVolume(r: THREE.WebGLRenderer): { rt: THREE.WebGL3DRenderTarget; bake: Bake } {
  const rt = new THREE.WebGL3DRenderTarget(TEXELS, TEXELS, TEXELS, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false }), t = rt.texture
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter
  const m = new THREE.ShaderMaterial({ uniforms: { z: { value: 0 } }, depthTest: false, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `uniform float z; varying vec2 vUv; ${NOISE.replace('hash3(i+o)', `hash3(mod(i+o,${CELLS}.))`)} void main(){ gl_FragColor=vec4(noise(vec3(vUv,z)*${CELLS}.)*.5+.5,0.,0.,1.); }` })
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), cam = new THREE.Camera()
  q.frustumCulled = false
  return { rt, bake: { what: q, run: () => {
    for (let i = 0; i < TEXELS; i++) { m.uniforms.z.value = (i + 0.5) / TEXELS; r.setRenderTarget(rt, i); r.render(q, cam) }
    r.setRenderTarget(null); q.geometry.dispose(); m.dispose()
  } } }
}

const MARCH = /* glsl */ `
precision highp float;
precision highp sampler3D;
uniform sampler2D uLight, uDust; uniform sampler3D uNoise; uniform vec3 uCam, uCore; uniform mat4 uInv; uniform int uSteps; uniform float uSeed;
varying vec2 vUv;
float n3(vec3 p){ return textureLod(uNoise,p/${CELLS}.,0.).r*2.-1.; }
void main(){
  vec4 f=uInv*vec4(vUv*2.-1.,1.,1.); vec3 rd=normalize(f.xyz/f.w-uCam), ro=uCam-uCore;
  // Slab that holds the disc and bulge.
  const float H=15.; vec3 bmin=vec3(-${HALF}.,-H,-${HALF}.), bmax=-bmin, a=(bmin-ro)/rd, b=(bmax-ro)/rd, lo=min(a,b), hi=max(a,b);
  float t0=max(max(max(lo.x,lo.y),lo.z),0.), t1=min(min(hi.x,hi.y),hi.z);
  if(t1<=t0){ gl_FragColor=vec4(0.); return; }
  // Most of the light sits on the plane, so spend the samples around the crossing.
  float tc=clamp(-ro.y/(abs(rd.y)<1e-4?1e-4:rd.y),t0,t1), A=sqrt(tc-t0), Z=sqrt(t1-tc);
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uSeed);
  vec3 sum=vec3(0.); float T=1.; int N=uSteps;
  for(int i=0;i<N;i++){
    float u0=mix(-A,Z,(float(i)+j)/float(N)), du=(A+Z)/float(N), t=tc+sign(u0)*u0*u0, dt=max(2.*abs(u0)*du,du*du*.5);
    vec3 p=ro+rd*t; vec2 uv=p.xz/${2 * HALF}.+.5; float r=length(p.xz)/106.;
    float h=.48+.72*r+6.6*exp(-r*r*52.);
    // Far from the plane there is nothing: skip the lookups.
    if(abs(p.y)>h*5.) continue;
    float lod=clamp(log2(t*.012),0.,5.);
    vec3 L=texture2DLodEXT(uLight,uv,lod).rgb; L*=L; float D=texture2DLodEXT(uDust,uv,lod).r;
    // The finer grain is turned a little against the coarser, so the two never repeat together.
    float n=n3(p*vec3(.42,1.1,.42))*.55+n3(vec3(p.x*.96+p.z*.28,p.y,p.z*.96-p.x*.28)*vec3(1.2,2.1,1.2)+7.)*.38, wisp=clamp(1.+1.9*n,.08,2.6);
    float e=exp(-abs(p.y)/h)/(2.*h), hd=h*.30, k=exp(-abs(p.y)/hd)/(2.*hd);
    float near=smoothstep(0.,14.,t);
    sum+=T*L*e*wisp*near*dt; T*=exp(-D*k*wisp*near*dt*1.25);
  }
  float l=dot(sum,vec3(.3,.55,.15)); sum=max(mix(vec3(l),sum,1.45),0.); gl_FragColor=vec4(sum,1.-T);
}`.replace(/texture2DLodEXT/g, 'textureLod')

/** Marched at reduced size into its own target, then laid over the painted deep, its dust in silhouette. */
export class GalaxyVolume {
  readonly plane: THREE.Mesh
  private rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false })
  readonly bake: Bake
  private noise: THREE.WebGL3DRenderTarget
  private was = new Float64Array(20)
  private u = { uNoise: { value: null as THREE.Texture | null }, uSteps: { value: 54 }, uSeed: { value: 0 }, uLight: { value: null as THREE.Texture | null }, uDust: { value: null as THREE.Texture | null }, uCam: { value: new THREE.Vector3() }, uCore: { value: new THREE.Vector3() }, uInv: { value: new THREE.Matrix4() } }
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: MARCH, depthTest: false, depthWrite: false }))
  private sc = new THREE.Scene()
  private cam = new THREE.OrthographicCamera()
  /** 0..1, how bright the galaxy is behind the map. */
  level = 1
  /** Samples along each ray, against the usual. */
  fine = 1
  /** Shifts the grain of the samples: several pictures added up then smooth each other out. */
  set seed(v: number) { this.u.uSeed.value = v }
  /** Settles once both are in, or have failed. */
  readonly came: Promise<void>
  /** Both baked maps are in. */
  get ready() { return !!this.u.uLight.value && !!this.u.uDust.value }

  /** `light` is what its stars are thrown down by, too. */
  constructor(renderer: THREE.WebGLRenderer, core: THREE.Vector3, light: ReturnType<typeof picture>, turn: () => Promise<boolean>) {
    this.came = Promise.all(([[this.u.uLight, light], [this.u.uDust, picture('img/dust.webp')]] as const).map(([u, from]) => from.then(async ({ t }) => { await send(renderer, t, turn); u.value = t }).catch((e) => console.warn('the galaxy did not load', e)))).then(() => {})
    const { rt, bake } = noiseVolume(renderer)
    this.noise = rt; this.bake = bake
    this.u.uNoise.value = this.noise.texture
    this.u.uCore.value.copy(core)
    this.quad.frustumCulled = false
    this.sc.add(this.quad)
    this.plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      // Not "transparent": it has to stay in the first pass, under the worlds.
      uniforms: { t: { value: this.rt.texture }, uLevel: { value: 1 }, uGain: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }',
      fragmentShader: 'uniform sampler2D t; uniform float uLevel, uGain; varying vec2 vUv; void main(){ vec4 c=texture2D(t,vUv); gl_FragColor=vec4(c.rgb*uGain,c.a*uLevel); }',
    }))
    this.plane.frustumCulled = false
    this.plane.renderOrder = -100
  }

  resize(w: number, h: number) { this.rt.setSize(Math.max(2, Math.round(w)), Math.max(2, Math.round(h))); this.was.fill(0) }
  /** For building the shader ahead of time. */
  get pass() { return this.sc }

  render(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, dist: number) {
    const out = (this.plane.material as THREE.ShaderMaterial).uniforms
    this.plane.visible = this.level > 0.002
    // Down among the worlds the galaxy is a backdrop, not the subject.
    out.uGain.value = this.level * (0.06 + 0.59 * THREE.MathUtils.smoothstep(dist, 2, 190))
    out.uLevel.value = Math.min(1, this.level)
    if (!this.plane.visible || !this.ready) return
    // It looks the same from the same place: march again only once the view has changed.
    const u = this.u, now = [...u.uInv.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse).elements, ...u.uCam.value.copy(cam.position), 1]
    if (now.every((v, i) => Math.abs(v - this.was[i]) < 1e-7)) return
    this.was.set(now)
    u.uSteps.value = Math.round((dist < 30 ? 30 : 54) * this.fine)
    r.setRenderTarget(this.rt)
    r.render(this.sc, this.cam)
    r.setRenderTarget(null)
  }

  dispose() { this.rt.dispose(); this.noise.dispose(); this.u.uLight.value?.dispose(); this.u.uDust.value?.dispose(); (this.quad.material as THREE.Material).dispose(); (this.plane.material as THREE.Material).dispose() }
}

// -- stars ------------------------------------------------------------------------

const STAR_V = /* glsl */ `
attribute vec4 iCol; ${MIN_PX} uniform float uDpr, uLevel; uniform bool uSky; varying vec3 vC;
void main(){ vec4 c=modelViewMatrix*vec4(position,1.); float d=length(c.xyz), px=uSky?iCol.w*uDpr:iCol.w/pxAt(d);
  // A star smaller than a pixel dims instead of shrinking, so the field never shimmers.
  float s=clamp(px,1.25*uDpr,7.*uDpr), k=uSky?1.:min(1.,px/s); vC=iCol.rgb*mix(.10,1.,k)*uLevel*(uSky?1.:smoothstep(.4,3.,d)); gl_PointSize=s; gl_Position=projectionMatrix*c; if(uSky) gl_Position.z=gl_Position.w*.99999; }`
const STAR_F = 'varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vC*pow(1.-r,2.2),1.); }'
const starMat = (sky: boolean) => new THREE.ShaderMaterial({ vertexShader: STAR_V, fragmentShader: STAR_F, uniforms: { uPx: { value: 0.001 }, uDpr: { value: 1 }, uLevel: { value: 1 }, uSky: { value: sky } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
/** Main-sequence tints with their rough abundance: many amber dwarfs, few blue giants. */
const TINT: [number, number, number][] = [[1, 0.62, 0.36], [1, 0.76, 0.52], [1, 0.90, 0.76], [1, 0.97, 0.94], [0.80, 0.88, 1], [0.62, 0.76, 1]]

function points(pos: Float32Array, col: Float32Array, mat: THREE.ShaderMaterial) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('iCol', new THREE.BufferAttribute(col, 4))
  const p = new THREE.Points(g, mat)
  // Never culled, but measured all the same if nobody has: 20 ms for so many.
  p.frustumCulled = false; g.boundingSphere = new THREE.Sphere()
  return p
}

/** The far sky, and a disc of stars thrown down in proportion to the baked light. */
export class Stars {
  /** Settles once its own stars are thrown down, or cannot be. */
  readonly came: Promise<void>
  readonly group = new THREE.Group()
  private sky: THREE.Points
  private mats = [starMat(true), starMat(false)]

  constructor(core: THREE.Vector3, light: ReturnType<typeof picture>, count = 150000) {
    const n = 11000, p = new Float32Array(n * 3), c = new Float32Array(n * 4), v = new THREE.Vector3(), roll = dice(3)
    for (let i = 0; i < n; i++) { v.setFromSphericalCoords(900, Math.acos(1 - 2 * roll()), roll() * 6.28319); const t = TINT[(roll() * 6) | 0], m = 0.06 + 0.8 * Math.pow(roll(), 7); p.set([v.x, v.y, v.z], i * 3); c.set([t[0] * m, t[1] * m, t[2] * m, 1.2 + 1.7 * Math.pow(roll(), 10)], i * 4) }
    this.sky = points(p, c, this.mats[0])
    this.sky.renderOrder = -90
    this.group.add(this.sky)
    this.came = light.then(({ blob }) => this.scatter(blob, core, count)).catch(() => {})
  }

  private async scatter(light: Blob, core: THREE.Vector3, count: number) {
    const N = 512, img = await createImageBitmap(light, { resizeWidth: N, resizeHeight: N, resizeQuality: 'medium' }), cv = document.createElement('canvas'); cv.width = cv.height = N
    const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0)
    const d = cx.getImageData(0, 0, N, N).data, w = new Worker(new URL('./scatter.ts', import.meta.url), { type: 'module' })
    w.postMessage({ d, N, half: HALF, core: core.toArray(), count, tint: TINT } satisfies Ask, [d.buffer])
    const [p, c] = await new Promise<[Float32Array, Float32Array]>((done, fail) => { w.onmessage = (e) => done(e.data); w.onerror = fail }).finally(() => w.terminate())
    const o = points(p, c, this.mats[1]); o.renderOrder = -80; this.group.add(o)
  }

  /** `crowd` is how full the far sky is here: thick by the Core, thin at the Rim. */
  frame(cam: THREE.Camera, px: number, dpr: number, level: number, crowd: number) {
    this.sky.position.copy((cam as THREE.PerspectiveCamera).position)
    for (const m of this.mats) { m.uniforms.uPx.value = px; m.uniforms.uDpr.value = dpr; m.uniforms.uLevel.value = level }
    this.sky.geometry.setDrawRange(0, Math.round(this.sky.geometry.attributes.position.count * crowd))
  }

  dispose() { this.group.traverse((o) => (o as THREE.Points).geometry?.dispose()); this.mats.forEach((m) => m.dispose()) }
}

/** Glare for the selected world's own sun or suns. */
export function sunSprites(n: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uFade: { value: 0 } },
    vertexShader: 'attribute vec4 iSun; varying vec2 q; varying float vT; void main(){ q=position.xy; vT=iSun.w; vec4 c=modelViewMatrix*vec4(iSun.xyz,1.); c.xy+=position.xy*1.5; gl_Position=projectionMatrix*c; }',
    fragmentShader: 'uniform float uFade; varying vec2 q; varying float vT; void main(){ float r=length(q); vec3 c=mix(vec3(1.,.86,.62),vec3(1.,.55,.34),vT); float ray=pow(max(0.,1.-abs(q.y)*26.),3.)*exp(-abs(q.x)*4.2)*.5; float g=smoothstep(.085,.070,r)*7.+exp(-r*17.)*1.5+exp(-r*5.)*.16*smoothstep(1.,.4,r)+ray*smoothstep(1.,.3,abs(q.x)); gl_FragColor=vec4(c*g*uFade,1.); }',
  })
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n
  const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([i * 0.42 - (n - 1) * 0.21, i * 0.10, 0, i ? 0.7 : 0], i * 4)
  g.setAttribute('iSun', new THREE.InstancedBufferAttribute(a, 4))
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 19
  return m
}

// -- nebulae and clusters -----------------------------------------------------------

const NEB_V = /* glsl */ `
attribute vec4 iPos, iCol; ${MIN_PX} varying vec3 vP; flat varying vec4 vC, vK; flat varying float vPxw;
void main(){ vec4 c=viewMatrix*vec4(iPos.xyz,1.); float d=length(c.xyz), pxw=pxAt(d), R=max(iPos.w,9.*pxw); if(c.z>R||iCol.a<0.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  float s=d>R*1.05?R*d/sqrt(d*d-R*R):R*8.; vec3 f=normalize(c.xyz), r=normalize(cross(f,vec3(0.,1.,0.))), u=cross(r,f); vP=c.xyz+(r*position.x+u*position.y)*s; vC=vec4(c.xyz,R); vK=iCol; vPxw=pxw; gl_Position=projectionMatrix*vec4(vP,1.); gl_Position.z=min(gl_Position.z,gl_Position.w*.9999); }`
const NEB_F = /* glsl */ `
precision highp float; uniform mat3 uView3; uniform float uTime, uBack; varying vec3 vP; flat varying vec4 vC, vK; flat varying float vPxw; ${NOISE}
void main(){ vec3 rd=normalize(vP), C=vC.xyz; float R=vC.w, b=dot(rd,C), m2=dot(C,C)-b*b; if(m2>R*R) discard; float h=sqrt(R*R-m2), ta=max(b-h,0.), tb=b+h; if(tb<=0.) discard;
  float seed=fract(vK.a)*50., kind=floor(vK.a), rp=R/vPxw; int o=rp>60.?5:3; vec3 s=vec3(0.); float T=1.; const int N=16; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), dt=(tb-ta)/float(N)/R;
  vec3 c2=mix(vK.rgb,vK.brg,.55);
  for(int i=0;i<N;i++){ vec3 p=uView3*(rd*mix(ta,tb,(float(i)+j)/float(N))-C)/R; float r=length(p); vec3 q=p*vec3(1.5,2.3,1.5)+seed; float w=fbm(q*1.1+uTime*.004,2); float d=smoothstep(-.10,.55,fbm(q*1.6+w*1.4,o)+.42-r*.95+.10*w)*smoothstep(1.,.72,r); if(kind>.5) d*=.42;
    vec3 e=mix(vK.rgb,c2,clamp(.5+w*2.2,0.,1.))*(.35+1.7*exp(-r*r*7.)); s+=T*e*d*dt*2.6; T*=exp(-d*dt*2.4); }
  if(kind>.5&&kind<1.5){ vec3 sp=uView3*(rd*b-C)/R; for(int k=0;k<3;k++){ float f=5.+float(k)*4.; vec3 c=cells(vec3(sp*f+seed)); s+=mix(vec3(1.,.86,.7),vec3(.7,.83,1.),c.z)*exp(-c.x*c.x*70.)*step(.35,c.z)*exp(-dot(sp,sp)*3.2)*1.5; } }
  gl_FragColor=vec4(s*uBack,(1.-T)*.55); }`
const NEB_COL = ['#ff7a9a', '#6fa8ff', '#ffb070', '#8af0d8', '#c48aff', '#ff6a5a', '#7ad0ff']

export class Nebulae {
  readonly mesh: THREE.Mesh
  private geo = new THREE.InstancedBufferGeometry()
  private a: THREE.InstancedBufferAttribute
  private list: Planet[]
  private code: number[]
  private u = { uPx: { value: 0.001 }, uTime: { value: 0 }, uBack: { value: 1 }, uView3: { value: new THREE.Matrix3() } }

  constructor(worlds: Planet[]) {
    this.list = worlds
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); this.geo.setIndex([0, 1, 2, 0, 2, 3])
    this.geo.instanceCount = worlds.length
    const pos = new Float32Array(worlds.length * 4), col = new Float32Array(worlds.length * 4), c = new THREE.Color()
    this.code = worlds.map((p, i) => { const s = seedOf(p.id), k = (p.kind === 'nebula' ? 0 : p.kind === 'cluster' ? 1 : 2) + s * 0.99; c.set(p.kind === 'belt' ? '#b89a78' : NEB_COL[Math.floor(s * 997) % NEB_COL.length]); pos.set([p.x, 0, p.z, p.kind === 'nebula' ? 1.5 : 1.15], i * 4); col.set([c.r, c.g, c.b, k], i * 4); return k })
    this.geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 4)); this.geo.setAttribute('iCol', (this.a = new THREE.InstancedBufferAttribute(col, 4)))
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({ vertexShader: NEB_V, fragmentShader: NEB_F, uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }

  setFilter(fn: (p: Planet) => boolean) { this.list.forEach((p, i) => this.a.setW(i, fn(p) ? this.code[i] : -1)); this.a.needsUpdate = true }
  frame(cam: THREE.PerspectiveCamera, px: number, t: number, back: number) { this.u.uBack.value = back; this.u.uPx.value = px; this.u.uTime.value = t; this.u.uView3.value.setFromMatrix4(cam.matrixWorld) }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose() }
}

// -- stations -------------------------------------------------------------------------

const HULL_V = 'attribute vec4 color; varying vec3 vN, vW; varying vec4 vK; void main(){ vK=color; vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }'
const HULL_F = /* glsl */ `
uniform vec3 uCore, uPaint; varying vec3 vN, vW; varying vec4 vK;
void main(){ vec3 N=normalize(vN), k=uCore-vW; k.y=0.; vec3 L=normalize(normalize(k)*.66+vec3(0.,.7,.1)), V=normalize(cameraPosition-vW), H=normalize(L+V);
  float ao=vK.r, d=max(dot(N,L),0.), rim=pow(1.-max(dot(N,V),0.),4.); vec3 base=mix(vec3(.23,.245,.27),uPaint*.7,vK.b*.65);
  vec3 c=base*(d*1.05*mix(.45,1.,ao)+vec3(.035,.05,.08)*ao)+vec3(.8,.85,1.)*pow(max(dot(N,H),0.),38.)*.16*ao+vec3(.25,.4,.7)*rim*.18;
  gl_FragColor=vec4(c+vK.g*vec3(1.,.74,.40)*1.25,1.); }`
const HULLS = ['wheel', 'spire', 'saucer', 'platform']
/** Which hull a station gets. The Wheel is a wheel; the rest are dealt out evenly. */
const hullOf = (p: Planet) => (p.kind === 'ringworld' ? 'ringworld' : p.name === 'The Wheel' ? 'wheel' : HULLS[Math.floor(seedOf(p.id) * 4)])

/** The hulls, fetched once: an edit builds the stations anew from the same ones. And the rock every belt is a tumble of. */
let hulls: Promise<Map<string, THREE.BufferGeometry>> | undefined
let rock: THREE.BufferGeometry | undefined

export class Stations {
  readonly group = new THREE.Group()
  private items: { p: Planet; o: THREE.Mesh; r: number; on: boolean }[] = []
  private mats: THREE.ShaderMaterial[] = []
  private visible: (p: Planet) => boolean = () => true
  private gone = false

  /** `ripe` settles when a thing can be drawn without a wait for its shaders. */
  constructor(worlds: Planet[], belts: Planet[], core: THREE.Vector3, ripe: (o: THREE.Object3D) => Promise<unknown>) {
    for (const p of belts) { const o = this.rocks(p, core); this.items.push({ p, o, r: 1, on: true }); this.group.add(o) }
    hulls ??= models.loadAsync('stations.glb').then((g) => {
      const geo = new Map<string, THREE.BufferGeometry>()
      g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) geo.set(o.name, (o as THREE.Mesh).geometry) })
      return geo
    })
    hulls.then(async (geo) => {
      if (this.gone) return
      const paint = ['#8a3b2c', '#b08a3a', '#3b5f86', '#7d7f84'].map((c) => new THREE.ShaderMaterial({ vertexShader: HULL_V, fragmentShader: HULL_F, uniforms: { uCore: { value: core }, uPaint: { value: new THREE.Color(c) } } }))
      await ripe(new THREE.Mesh(geo.get('wheel'), paint[0]))
      if (this.gone) return
      this.mats.push(...paint)
      for (const p of worlds) {
        const s = seedOf(p.id), o = new THREE.Mesh(geo.get(hullOf(p)), paint[Math.floor(s * 97) % 4])
        o.position.set(p.x, 0, p.z); o.rotation.set((s - 0.5) * 0.5, s * 6, (seedOf(p.id + 3) - 0.5) * 0.5)
        this.items.push({ p, o, r: p.kind === 'ringworld' ? 0.62 : p.big ? 0.56 : 0.42, on: this.visible(p) })
        this.group.add(o)
      }
    }).catch((e) => { hulls = undefined; console.warn('stations did not load', e) })
  }

  /** A tumble of rocks for each asteroid field. */
  private rocks(p: Planet, core: THREE.Vector3) {
    const n = 90, g = (rock ??= (() => {
      const ico = new THREE.IcosahedronGeometry(1, 5)
      ico.deleteAttribute('normal'); ico.deleteAttribute('uv')
      const g = mergeVertices(ico), v = new THREE.Vector3(), a = g.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const k = 1 + 0.22 * Math.sin(v.x * 3.1 + v.y * 2.3) + 0.16 * Math.sin(v.y * 5.7 + v.z * 4.1) + 0.08 * Math.sin(v.x * 11 + v.z * 9); a.setXYZ(i, v.x * k, v.y * k * 0.78, v.z * k * 0.9) }
      g.computeVertexNormals()
      return g
    })())
    const mat = new THREE.ShaderMaterial({ uniforms: { uCore: { value: core } }, vertexShader: 'varying vec3 vN, vW, vO; void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; vO=position+instanceMatrix[3].xyz*9.; vN=mat3(modelMatrix*instanceMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }', fragmentShader: `uniform vec3 uCore; varying vec3 vN, vW, vO; ${NOISE} void main(){ vec3 k=uCore-vW; k.y=0.; vec3 L=normalize(normalize(k)*.66+vec3(0.,.7,.1)); vec3 b=vec3(fbm(vO*4.,4),fbm(vO*4.+9.,4),fbm(vO*4.+23.,4)); float g=fbm(vO*2.5+5.,4); gl_FragColor=vec4(mix(vec3(.20,.17,.15),vec3(.36,.31,.27),g+.5)*(max(dot(normalize(normalize(vN)+b*1.5),L),0.)*1.15+.012),1.); }` })
    const o = new THREE.InstancedMesh(g, mat, n), q = new THREE.Object3D()
    for (let i = 0; i < n; i++) { const h = (k: number) => seedOf(p.id * 31 + i * 7 + k), t = h(1) * 6.283, r = 0.15 + 0.95 * Math.sqrt(h(2)), s = 0.012 + 0.075 * h(3) ** 4; q.position.set(Math.cos(t) * r, (h(4) - 0.5) * 0.34, Math.sin(t) * r); q.rotation.set(h(5) * 6, h(6) * 6, 0); q.scale.setScalar(s); q.updateMatrix(); o.setMatrixAt(i, q.matrix) }
    o.position.set(p.x, 0, p.z)
    this.mats.push(mat)
    return o
  }

  setFilter(fn: (p: Planet) => boolean) { this.visible = fn; for (const i of this.items) i.on = fn(i.p) }
  frame(cam: THREE.Camera, px: number, t: number, still: boolean, focus: Planet | null, k: number) {
    for (const i of this.items) { i.o.visible = i.on; if (!i.on) continue; i.o.scale.setScalar(i.p.kind === 'belt' ? 1 : Math.max(i.r * (i.p === focus ? 1 : 1 - 0.6 * k), px * cam.position.distanceTo(i.o.position) * 5)); if (!still) i.o.rotation.y = seedOf(i.p.id) * 6 + t * 0.03 }
  }
  dispose() { this.gone = true; this.items.forEach((i) => i.o.geometry.dispose()); this.mats.forEach((m) => m.dispose()) }
}
