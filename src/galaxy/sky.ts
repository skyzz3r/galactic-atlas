/**
 * Everything beyond the map: the painted deep, the two neighbour galaxies the plate's
 * inset shows, and the thin outer reaches of this one.
 *
 * The deep is painted once, at start, into a cube map of densities rather than colours.
 * Each region then lights those same clouds its own way, so moving between regions is a
 * change of weather, not a change of picture.
 */
import * as THREE from 'three'
import { dice } from './dice.ts'
import { MIN_PX, NOISE } from './glsl.ts'

type Mood = { a: string; b: string; gas: number; dust: number; stars: number; far: number; storm: number }
const mood = (a: string, b: string, gas: number, dust: number, stars: number, far: number, storm = 0): Mood => ({ a, b, gas, dust, stars, far, storm })
/** Warm and crowded at the middle, thinning and cooling outwards; rough weather in the unmapped west. */
const MOODS: Record<string, Mood> = {
  map: mood('#22365e', '#3a2148', 0.42, 0.7, 0.85, 1.0),
  'Deep Core': mood('#ffb347', '#ff7a2e', 1.25, 0.9, 1.0, 0.1),
  Core: mood('#f2a654', '#a8583a', 0.80, 0.9, 0.86, 0.25),
  Colonies: mood('#d98a5a', '#7a3d58', 0.82, 0.8, 0.68, 0.4),
  'Inner Rim Territories': mood('#b8687a', '#5a3a86', 0.78, 0.8, 0.56, 0.5),
  'Expansion Region': mood('#7d5ac0', '#33408c', 0.76, 0.8, 0.48, 0.6),
  'Mid Rim Territories': mood('#4a68c4', '#2a6a8a', 0.66, 0.7, 0.40, 0.8),
  'Outer Rim Territories': mood('#2d5580', '#1b2c4e', 0.44, 0.5, 0.26, 1.1),
  'Hutt Space': mood('#8a8a2c', '#3f6a3a', 0.80, 1.0, 0.34, 0.5),
  'Bothan Space': mood('#2f9c8c', '#27507e', 0.72, 0.7, 0.42, 0.7),
  'Corporate Sector': mood('#7c8896', '#3c4a60', 0.52, 0.6, 0.38, 0.9),
  'Unknown Regions': mood('#7c3f86', '#22788a', 1.0, 1.2, 0.20, 0.5, 1),
  'Wild Space': mood('#33415a', '#1c2030', 0.34, 0.5, 0.16, 1.3, 0.15),
}

const PAINT = /* glsl */ `
varying vec3 vD; ${NOISE}
void main(){
  // Nine noises in one loop, so each kind is compiled once and not nine times. The first three are the wind that combs the rest.
  vec3 d=normalize(vD); float v[9]=float[9](0.,0.,0.,0.,0.,0.,0.,0.,0.); int nine=d.x<2.?9:0;
  for(int i=0;i<nine;i++){ vec3 w=vec3(v[0],v[1],v[2]), q=i<3?d*1.6+(i==0?3.:i==1?17.:41.):i==3?d*1.9+w*1.5:i==4?d*2.4+w*1.8+70.:i==5?d*1.3+50.:i==6?d*3.1+w*2.:i==7?d*3.7+w*2.+9.:d*2.6+w*2.4+30.;
    if(i<6) v[i]=fbm(q,i<3?4:i<5?8:3); else v[i]=ridged(q,i<8?7:8); }
  // Two banks of gas that lean away from each other, combed by the same wind.
  float a=smoothstep(.02,.62,v[3]+.18+.22*dot(d,normalize(vec3(.5,.35,-.8))));
  float b=smoothstep(.05,.66,v[4]+.14-.20*dot(d,normalize(vec3(.6,-.2,-.6))));
  a*=.55+.9*v[6]; b*=.55+.9*v[7];
  float dust=smoothstep(.45,1.05,v[8])*smoothstep(-.25,.25,v[5]+.1);
  // Far galaxies: flecks with a tilt, a heart and a colourless glow.
  float far=0.; for(int L=0;L<2;L++){ float f=5.5+float(L)*7.; vec3 q=d*f+float(L)*31., i=floor(q);
    int n=d.x<2.?27:0; for(int k=0;k<n;k++){ vec3 c=i+vec3(k%3,(k/3)%3,k/9)-1., h=hash3(c+7.); if(h.x<.84) continue;
      vec3 p=normalize((c+.5+(hash3(c)-.5)*.6)-float(L)*31.); vec3 e=normalize(cross(p,h-.5)), u=cross(p,e); vec3 o=d-p; if(dot(d,p)<.9) continue;
      vec2 v=vec2(dot(o,e),dot(o,u)/mix(.18,.9,h.y))*f; float r=length(v), an=atan(v.y,v.x), s=mix(88.,30.,pow(h.z,7.)); far+=(exp(-r*s)*.85+exp(-r*s*.42)*.13*(.75+.25*sin(an*2.+log(r+.01)*5.)))*mix(.25,1.,h.z*h.z); } }
  gl_FragColor=vec4(clamp(a*.62,0.,1.),clamp(b*.62,0.,1.),clamp(dust,0.,1.),clamp(far,0.,1.));
}`

const DEEP = /* glsl */ `
uniform samplerCube uMap; uniform vec3 uA, uB, uBolt; uniform float uGas, uDust, uFar, uLevel, uFlash; varying vec3 vD;
void main(){ vec3 d=normalize(vD); vec4 m=textureCube(uMap,d); m.rgb*=m.rgb;
  vec3 c=(uA*m.r*(1.+m.r)+uB*m.g)*uGas*1.25; c*=1.-clamp(m.b*uDust,0.,1.)*.86;
  // Lightning inside the cloud: it lights the gas round it, never the empty dark.
  float near=max(dot(d,uBolt),0.); c+=(uA*.6+vec3(.5,.6,.9))*uFlash*(m.r+m.g+.04)*(pow(near,18.)*1.6+pow(near,160.)*5.);
  c+=vec3(.86,.90,1.)*m.a*uFar*.34*(1.-m.b*.7); gl_FragColor=vec4(c*uLevel,1.); }`

/** Something worked out once, at the start: build the shader for `what`, then run it. */
export type Bake = { what: THREE.Object3D; run: () => void }

export class Sky {
  readonly bake: Bake
  readonly dome: THREE.Mesh
  readonly cube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  /** How many of the far stars are out, 0..1. */
  stars = MOODS.map.stars
  private u = { uMap: { value: this.cube.texture }, uA: { value: new THREE.Color(MOODS.map.a) }, uB: { value: new THREE.Color(MOODS.map.b) }, uGas: { value: 0 }, uDust: { value: 0.7 }, uFar: { value: 1 }, uLevel: { value: 1 }, uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0, 1, 0) } }
  private storm = 0
  private bolt = 0
  private to = new THREE.Color()

  constructor(renderer: THREE.WebGLRenderer) {
    const paint = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: PAINT, blending: THREE.NoBlending }))
    const sc = new THREE.Scene()
    sc.add(paint)
    this.bake = { what: sc, run: () => { new THREE.CubeCamera(0.1, 100, this.cube).update(renderer, sc); paint.geometry.dispose(); (paint.material as THREE.Material).dispose() } }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 20), new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthTest: false, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: DEEP }))
    this.dome.frustumCulled = false
    this.dome.renderOrder = -110
  }

  frame(cam: THREE.Camera, region: string | null, dt: number, still: boolean, level: number) {
    const m = MOODS[region ?? 'map'] ?? MOODS.map, k = still ? 1 : 1 - Math.exp(-dt * 1.7), u = this.u, go = (a: number, b: number) => a + (b - a) * k
    this.dome.position.copy(cam.position)
    u.uA.value.lerp(this.to.set(m.a), k); u.uB.value.lerp(this.to.set(m.b), k)
    u.uGas.value = go(u.uGas.value, m.gas * (region ? 0.62 : 1)); u.uDust.value = go(u.uDust.value, m.dust); u.uFar.value = go(u.uFar.value, m.far)
    this.stars = go(this.stars, m.stars); this.storm = go(this.storm, m.storm)
    u.uLevel.value = level
    // A strike flickers two or three times, then the cloud goes dark again.
    if (!still && this.storm > 0.05 && Math.random() < dt * 0.55 * this.storm) { this.bolt = 1; u.uBolt.value.randomDirection().setY(Math.random() * 0.9 - 0.45).normalize() }
    this.bolt = Math.max(0, this.bolt - dt * 1.9)
    u.uFlash.value = this.storm * this.bolt * (Math.random() < 0.72 ? this.bolt : 0.12)
  }
  /**
   * The same sky at a given moment, without easing into it: part way (`k`) from the map's own to that of a region, with its
   * storms on the clock `t`.
   */
  set(cam: THREE.Camera, region: string | null, k: number, t: number, gas: number, far: number) {
    const a = MOODS.map, b = MOODS[region ?? 'map'] ?? a, u = this.u, mix = (x: number, y: number) => x + (y - x) * k, own = region ? 0.62 : 1
    this.dome.position.copy(cam.position)
    u.uA.value.set(a.a).lerp(this.to.set(b.a), k); u.uB.value.set(a.b).lerp(this.to.set(b.b), k)
    u.uGas.value = mix(a.gas, b.gas * own) * gas; u.uDust.value = mix(a.dust, b.dust); u.uFar.value = mix(a.far, b.far) * far; u.uLevel.value = 1
    this.stars = mix(a.stars, b.stars)
    const n = Math.floor(t / 1.7), roll = dice(n * 7919 + 13), storm = b.storm * k, hit = roll() < storm * 0.62, bolt = Math.max(0, 1 - (t - n * 1.7) * 1.9)
    const y = roll() * 0.9 - 0.45, turn = roll() * 6.283
    u.uBolt.value.set(Math.cos(turn), y, Math.sin(turn)).normalize()
    u.uFlash.value = hit ? storm * bolt * (dice(Math.floor(t * 30) + n)() < 0.72 ? bolt : 0.12) : 0
  }
  dispose() { this.cube.dispose(); this.dome.geometry.dispose(); (this.dome.material as THREE.Material).dispose() }
}

// -- the neighbours --------------------------------------------------------------------

const DISC = /* glsl */ `
uniform float uLevel, uTurn; uniform vec3 uHeart, uArm; uniform vec2 uShape; varying vec2 p; ${NOISE}
void main(){ float r=length(p); if(r>1.) discard; float a=atan(p.y,p.x)+uTurn, l=log(r+.04)*uShape.x;
  float n=fbm(vec3(p*5.,uShape.x),6), arm=pow(.5+.5*cos(uShape.y*(a-l)+n*3.2),2.2), cl=smoothstep(-.35,.45,fbm(vec3(cos(a-l)*r*7.,sin(a-l)*r*7.,2.),6));
  float edge=1.-smoothstep(.45,1.,r+n*.35), body=(arm*.85+.18)*cl*edge*exp(-r*1.7), heart=exp(-r*r*70.)*1.5+exp(-r*7.5)*.62;
  float dust=smoothstep(.55,1.05,ridged(vec3(cos(a-l)*r*6.,sin(a-l)*r*6.,7.),5))*smoothstep(.05,.2,r)*edge;
  vec3 c=(uHeart*heart+uArm*body*1.5+vec3(1.,.45,.55)*arm*smoothstep(.45,.8,noise(vec3(p*26.,1.)))*edge*.35)*(1.-dust*.65);
  gl_FragColor=vec4(c*uLevel,1.); }`

/**
 * Rishi Maze and the Far Galaxy, on the sides of the disc the plate's inset puts them:
 * one above the Kamino side, one below the opposite edge. They stand further out than
 * the inset draws them, so neither ever covers the map.
 */
type Three = [number, number, number]
export const NEIGHBOURS: { name: string; by: string; at: Three; r: number; tilt: Three; heart: string; arm: string; shape: [number, number] }[] = [
  { name: 'Rishi Maze', by: 'Kamino', at: [101, 75, 10], r: 15, tilt: [0.5, 0.1, -0.62], heart: '#ffd9b0', arm: '#7fa4ff', shape: [2.3, 3] },
  { name: 'Far Galaxy', by: 'Seatos', at: [-166, -46, -94], r: 26, tilt: [0.55, 0.2, 0.55], heart: '#ffc890', arm: '#b98cff', shape: [3.1, 2] },
]
export class Neighbours {
  readonly group = new THREE.Group()
  private mats: THREE.ShaderMaterial[] = []
  constructor() {
    for (const n of NEIGHBOURS) {
      const m = new THREE.ShaderMaterial({ uniforms: { uLevel: { value: 1 }, uTurn: { value: 0 }, uHeart: { value: new THREE.Color(n.heart) }, uArm: { value: new THREE.Color(n.arm) }, uShape: { value: new THREE.Vector2(...n.shape) } }, vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: DISC, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
      const o = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), m)
      o.position.set(...n.at); o.rotation.set(...n.tilt); o.scale.setScalar(n.r); o.renderOrder = -86
      this.mats.push(m); this.group.add(o)
    }
  }
  frame(t: number, level: number) { this.group.visible = level > 0.01; for (const m of this.mats) { m.uniforms.uLevel.value = level; m.uniforms.uTurn.value = t * 0.004 } }
  dispose() { this.group.children.forEach((o) => (o as THREE.Mesh).geometry.dispose()); this.mats.forEach((m) => m.dispose()) }
}

// -- past the printed edge ---------------------------------------------------------------

const GAS = /* glsl */ `
varying vec2 p; ${NOISE}
void main(){ float r=length(p); if(r>250.||r<70.){ gl_FragColor=vec4(0.); return; } vec3 q=vec3(p*.021,3.); float n=fbm(q,6), a=atan(-p.y,p.x)-3.4*log(r/106.)+n*1.3;
  float arm=pow(.5+.5*cos(2.*a+1.2),2.), cl=smoothstep(-.10,.55,fbm(vec3(p*.034,8.)+n*.8,7)), f=smoothstep(82.,126.,r)*(1.-smoothstep(130.,246.,r));
  gl_FragColor=vec4(mix(vec3(.16,.24,.52),vec3(.40,.24,.50),clamp(.5+n*1.6,0.,1.))*(.18+arm)*cl*f*.34,1.); }`

/** Star streams and thin gas that carry the arms on beyond the last square of the grid. */
export class Reaches {
  readonly bake: Bake
  readonly group = new THREE.Group()
  private gas: THREE.ShaderMaterial
  private pts: THREE.ShaderMaterial
  private rt = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 })
  constructor(renderer: THREE.WebGLRenderer, core: THREE.Vector3, count = 34000) {
    // The gas never changes, so it is worked out once instead of on every frame.
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 p; void main(){ p=position.xy*250.; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: GAS, depthTest: false }))
    quad.frustumCulled = false
    this.bake = { what: quad, run: () => { renderer.setRenderTarget(this.rt); renderer.render(quad, new THREE.Camera()); renderer.setRenderTarget(null); quad.geometry.dispose(); quad.material.dispose() } }
    this.gas = new THREE.ShaderMaterial({ uniforms: { uLevel: { value: 1 }, t: { value: this.rt.texture } }, vertexShader: 'varying vec2 u; void main(){ u=position.xz/500.+.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'uniform sampler2D t; uniform float uLevel; varying vec2 u; void main(){ gl_FragColor=vec4(texture2D(t,u).rgb*uLevel,1.); }', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
    const g = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), this.gas)
    g.position.set(core.x, -0.6, core.z); g.renderOrder = -84
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 4), c = new THREE.Color(), roll = dice(5), gauss = () => (roll() + roll() + roll() - 1.5) * 1.3
    for (let i = 0; i < count; i++) {
      const loose = roll() < 0.34, r = 92 + 150 * roll() ** 1.7, a = loose ? roll() * 6.283 : (roll() < 0.5 ? 0 : Math.PI) + 3.4 * Math.log(r / 106) - 0.6 + gauss() * 0.42, m = (0.16 + 0.9 * roll() ** 6) * (1 - (r - 92) / 175)
      pos.set([core.x + Math.cos(a) * r, gauss() * (1.6 + (r - 92) * 0.035), core.z - Math.sin(a) * r], i * 3)
      c.setHSL(roll() < 0.4 ? 0.08 : 0.61, 0.6, 0.78)
      col.set([c.r * m, c.g * m, c.b * m, 0.05 + 0.10 * roll() ** 5], i * 4)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('iCol', new THREE.BufferAttribute(col, 4))
    this.pts = new THREE.ShaderMaterial({ uniforms: { uPx: { value: 0.001 }, uDpr: { value: 1 }, uLevel: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 iCol; ${MIN_PX} uniform float uDpr, uLevel; varying vec3 vC; void main(){ vec4 c=modelViewMatrix*vec4(position,1.); float px=iCol.w/pxAt(length(c.xyz)), s=clamp(px,1.25*uDpr,5.*uDpr); vC=iCol.rgb*mix(.25,1.,min(1.,px/s))*uLevel; gl_PointSize=s; gl_Position=projectionMatrix*c; }`,
      fragmentShader: 'varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); if(r>1.) discard; gl_FragColor=vec4(vC*pow(1.-r,2.),1.); }' })
    const p = new THREE.Points(geo, this.pts)
    p.frustumCulled = false; p.renderOrder = -83
    this.group.add(g, p)
  }
  frame(px: number, dpr: number, level: number) { this.group.visible = level > 0.01; this.gas.uniforms.uLevel.value = level; const u = this.pts.uniforms; u.uPx.value = px; u.uDpr.value = dpr; u.uLevel.value = level }
  dispose() { this.group.children.forEach((o) => (o as THREE.Mesh).geometry.dispose()); this.gas.dispose(); this.pts.dispose(); this.rt.dispose() }
}
