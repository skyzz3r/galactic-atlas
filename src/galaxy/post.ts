/**
 * From the scene to the screen in one step.
 *
 * The scene is drawn once, multisampled, in a compact HDR format. Its bright parts go
 * down a chain of ever smaller images and back up, which is the glow. One last pass
 * then does everything that needs full size: glow, lens, film curve and lightspeed.
 */
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { LENS } from './lens.ts'

/** Half the size of a half-float pixel. The few devices that cannot draw to it get half floats. */
const hdr = (r: THREE.WebGLRenderer) => (r.extensions.has('EXT_color_buffer_float') ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } : { type: THREE.HalfFloatType })
const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
/** How much each size adds, from a quarter of the view (a tight halo) down to a 256th (a haze over everything). */
const WEIGHT = [0.44, 0.24, 0.34, 0.34, 0.42, 0.5, 0.56]

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, add = false) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NoBlending, transparent: add })

/** Another way to end: the studio's own last pass, to a target of its own, with something done to the picture before it glows. */
export type Finish = { lens: THREE.ShaderMaterial; to: THREE.WebGLRenderTarget | null; through?: (from: THREE.WebGLRenderTarget) => THREE.WebGLRenderTarget }

export class Post {
  readonly target: THREE.WebGLRenderTarget
  readonly lens: THREE.ShaderMaterial
  readonly mips: THREE.WebGLRenderTarget[]
  private u = { t: { value: null as THREE.Texture | null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }
  // Four taps between pixels read all sixteen, so a one-pixel star never blinks in the glow.
  private bright = pass(`uniform sampler2D t; uniform vec2 uPx; varying vec2 vUv;
    vec3 b(vec2 o){ vec3 c=min(texture2D(t,vUv+o*uPx).rgb,vec3(40.)); return c*smoothstep(.95,.96,dot(c,vec3(.299,.587,.114))); }
    void main(){ gl_FragColor=vec4((b(vec2(-1.,-1.))+b(vec2(1.,-1.))+b(vec2(-1.,1.))+b(vec2(1.,1.)))*.25,1.); }`, this.u)
  private down = pass(`uniform sampler2D t; uniform vec2 uPx; varying vec2 vUv;
    void main(){ gl_FragColor=vec4(texture2D(t,vUv).rgb*.5+(texture2D(t,vUv-uPx).rgb+texture2D(t,vUv+uPx).rgb+texture2D(t,vUv+vec2(uPx.x,-uPx.y)).rgb+texture2D(t,vUv+vec2(-uPx.x,uPx.y)).rgb)*.125,1.); }`, this.u)
  private up = pass(`uniform sampler2D t; uniform vec2 uPx; uniform float uK; varying vec2 vUv;
    void main(){ vec2 d=uPx*2.; vec3 c=texture2D(t,vUv+vec2(d.x,0.)).rgb+texture2D(t,vUv-vec2(d.x,0.)).rgb+texture2D(t,vUv+vec2(0.,d.y)).rgb+texture2D(t,vUv-vec2(0.,d.y)).rgb;
      c+=2.*(texture2D(t,vUv+uPx).rgb+texture2D(t,vUv-uPx).rgb+texture2D(t,vUv+vec2(uPx.x,-uPx.y)).rgb+texture2D(t,vUv+vec2(-uPx.x,uPx.y)).rgb); gl_FragColor=vec4(c*uK/12.,1.); }`, this.u, true)
  private quad = new FullScreenQuad()
  /** For building the shaders ahead of time: the last pass, and those of the glow. */
  readonly last = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  readonly steps = new THREE.Group().add(...[this.bright, this.down, this.up].map((m) => new THREE.Mesh(this.last.geometry, m)))

  constructor(private r: THREE.WebGLRenderer) {
    this.target = new THREE.WebGLRenderTarget(2, 2, { ...hdr(r), samples: 4 })
    this.mips = WEIGHT.map(() => new THREE.WebGLRenderTarget(2, 2, { ...hdr(r), depthBuffer: false }))
    this.lens = new THREE.ShaderMaterial({ ...LENS, depthTest: false, depthWrite: false })
    this.lens.uniforms = THREE.UniformsUtils.clone(LENS.uniforms)
    this.lens.uniforms.tDiffuse.value = this.target.texture
    this.lens.uniforms.tGlow.value = this.mips[0].texture
    this.last.material = this.lens
  }

  set strength(v: number) { this.lens.uniforms.uGlow.value = v * WEIGHT[0] }
  static readonly glowing = WEIGHT[0]

  /** What the scene is drawn on: with an alpha channel, with its depth kept, and how finely its edges are sampled. */
  shape(alpha: boolean, depth: boolean, samples: number) {
    const t = this.target
    if (alpha === (t.texture.format === THREE.RGBAFormat && this.compact) && depth === !!t.depthTexture && samples === t.samples) return
    t.dispose()
    if (this.compact) Object.assign(t.texture, alpha ? { format: THREE.RGBAFormat, type: THREE.HalfFloatType } : hdr(this.r))
    t.depthTexture?.dispose()
    t.depthTexture = depth ? new THREE.DepthTexture(t.width, t.height, THREE.UnsignedIntType) : null
    t.samples = samples
  }
  /** Drawn in a format that has no alpha channel. */
  private get compact() { return hdr(this.r).type !== THREE.HalfFloatType }

  resize(w: number, h: number) {
    this.target.setSize(w, h)
    this.mips.forEach((m, i) => m.setSize(Math.max(1, Math.round(w / (4 << i))), Math.max(1, Math.round(h / (4 << i)))))
    this.lens.uniforms.uGlowPx.value.set(1 / this.mips[0].width, 1 / this.mips[0].height)
  }

  private draw(m: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, px = 0.5) {
    this.u.t.value = from.texture; this.u.uPx.value.set(px / from.width, px / from.height)
    this.quad.material = m; this.r.setRenderTarget(to); this.quad.render(this.r)
  }
  // Three steps by name, so scripts/bench.js can time each.
  private view(scene: THREE.Scene, cam: THREE.Camera) { this.r.setRenderTarget(this.target); this.r.render(scene, cam) }
  private glow(from = this.target) {
    const m = this.mips
    this.draw(this.bright, from, m[0], 1)
    for (let i = 1; i < m.length; i++) this.draw(this.down, m[i - 1], m[i], 1)
    for (let i = m.length - 1; i > 0; i--) { this.u.uK.value = WEIGHT[i] / WEIGHT[i - 1]; this.draw(this.up, m[i], m[i - 1]) }
  }
  private finish(lens = this.lens, to: THREE.WebGLRenderTarget | null = null) { this.quad.material = lens; this.r.setRenderTarget(to); this.quad.render(this.r) }

  /** Only the scene, on `target`: for whoever finishes it later. */
  expose(scene: THREE.Scene, cam: THREE.Camera) { this.view(scene, cam) }
  /** Glow and last pass for a picture that is already there. */
  develop(from: THREE.WebGLRenderTarget, lens: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.r.autoClear = false
    if (lens.uniforms.uGlow.value > 0) this.glow(from)
    this.finish(lens, to)
    this.r.autoClear = true
  }

  /** `scene` null: nothing outside can be seen (inside hyperspace), so nothing outside is drawn. */
  render(scene: THREE.Scene | null, cam: THREE.Camera, end?: Finish) {
    if (scene) this.view(scene, cam)
    const lens = end?.lens ?? this.lens
    let from = this.target
    // Every step below covers its whole target, and the way up adds to what is there.
    this.r.autoClear = false
    if (scene && end?.through) from = end.through(from)
    if (scene && lens.uniforms.uGlow.value > 0) this.glow(from)
    this.finish(lens, end?.to)
    this.r.autoClear = true
  }

  dispose() { this.target.dispose(); this.mips.forEach((m) => m.dispose()); for (const m of [this.lens, this.bright, this.down, this.up]) m.dispose(); this.quad.dispose() }
}
