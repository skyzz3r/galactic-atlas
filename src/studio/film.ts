/**
 * What the studio does between the scene and the finished picture.
 *
 * In the preview one moment goes straight to the screen. For an export, several moments
 * within the shutter's opening are added up as light, each shifted by part of a pixel: that is
 * motion blur and smooth edges at once. The sum is developed once, like film: glow, colour,
 * grain, then the flat graphics and the alpha channel. Only inside a jump, where the lens itself
 * makes the picture, every moment is developed on its own.
 */
import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { LENS } from '../galaxy/lens.ts'
import { Post } from '../galaxy/post.ts'
import type { Take } from './camera.ts'

const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }'
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false })

/** How far out of focus each point is, next to its colour, at half size. Lanes, borders and gas leave no depth, but they lie in the galaxy's plane, so the plane stands in for them. */
const SPREAD = /* glsl */ `
uniform sampler2D t; uniform highp sampler2D tDepth; uniform mat4 uInv; uniform vec3 uEyeAt; uniform float uFocus, uOpen; varying vec2 vUv;
void main(){ float z=texture2D(tDepth,vUv).r; vec4 p=uInv*vec4(vUv*2.-1.,z*2.-1.,1.), f=uInv*vec4(vUv*2.-1.,1.,1.); vec3 rd=normalize(f.xyz/f.w-uEyeAt);
  float d=z>=.99999?1e4:distance(p.xyz/p.w,uEyeAt), k=-uEyeAt.y/(abs(rd.y)<1e-5?1e-5:rd.y); if(k>0.) d=min(d,k);
  gl_FragColor=vec4(min(texture2D(t,vUv).rgb,vec3(60.)),clamp(uOpen*sign(d-uFocus)*max(0.,abs(d-uFocus)/d-.05),-1.,1.)); }`
/** Gathered in a spiral of golden turns. A point only lends its light as far as its own blur reaches, so what is sharp does not smear over what is not. */
const GATHER = /* glsl */ `
uniform sampler2D t; uniform vec2 uReach; varying vec2 vUv;
void main(){ vec4 me=texture2D(t,vUv); vec3 s=me.rgb; float w=1., big=abs(me.a), j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*6.283;
  for(int i=1;i<56;i++){ float r=sqrt(float(i)/56.), a=float(i)*2.39996+j; vec4 q=texture2D(t,vUv+vec2(cos(a),sin(a))*r*uReach); float c=q.a>me.a?min(abs(q.a),abs(me.a)*1.6+.02):abs(q.a), k=smoothstep(r-.08,r+.04,c); s+=q.rgb*k; w+=k; big=max(big,abs(q.a)*k); }
  gl_FragColor=vec4(s/w,big); }`
const LAY = /* glsl */ `
uniform sampler2D t, tSoft; varying vec2 vUv;
void main(){ vec4 a=texture2D(t,vUv), b=texture2D(tSoft,vUv); gl_FragColor=vec4(mix(a.rgb,b.rgb,smoothstep(.02,.10,b.a)),a.a); }`

const PRINT = /* glsl */ `
uniform sampler2D tSum, tFlat; uniform float uGrain, uTime, uFlat, uClear; varying vec2 vUv;
float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
void main(){ vec4 s=texture2D(tSum,vUv); vec3 c=pow(max(s.rgb,0.),vec3(1./2.2)); float A=uClear>0.?clamp(s.a,0.,1.):1.;
  c+=(h1(vUv*vec2(1613.,971.)+fract(uTime)*7.)-.5)*.016*uGrain*A;
  // The flat layers go over it as the browser lays them over the preview.
  if(uFlat>0.){ vec4 g=texture2D(tFlat,vUv); c=g.rgb+c*(1.-g.a); A=g.a+A*(1.-g.a); }
  if(uClear>0.) c=A>.0005?c/A:vec3(0.);
  gl_FragColor=vec4(clamp(c,0.,1.),A); }`

const hdr = { type: THREE.HalfFloatType, depthBuffer: false } as const
const color = (c: string) => new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace)

/** A picture as video has it, four bytes to a pixel here: rows of light, then rows of blue and red by turns at half the size, in the range from 16 that players and editors expect. To the right of it, if there is room, how opaque it is. */
const PACK = /* glsl */ `
uniform sampler2D t; uniform ivec2 uSize; uniform int uLine;
const vec3 L=vec3(.2126,.7152,.0722);
vec4 at(int x,int y){ return clamp(texelFetch(t,ivec2(clamp(x,0,uSize.x-1),uSize.y-1-min(y,uSize.y-1)),0),0.,1.); }
float one(int x,int y){
  bool veil=x>=uLine; if(veil) x-=uLine;
  if(y<uSize.y){ vec4 c=at(x,y); return veil?c.a:(16.+219.*dot(c.rgb,L))/255.; }
  if(veil) return 128./255.;
  bool red=(x&1)==1; x-=x&1; y=(y-uSize.y)*2;
  vec3 c=(at(x-1,y)+at(x+1,y)+at(x-1,y+1)+at(x+1,y+1)+2.*(at(x,y)+at(x,y+1))).rgb/8.;
  return (128.+224.*(red?(c.r-dot(c,L))/1.5748:(c.b-dot(c,L))/1.8556))/255.;
}
void main(){ ivec2 p=ivec2(gl_FragCoord.xy); p.x*=4; gl_FragColor=vec4(one(p.x,p.y),one(p.x+1,p.y),one(p.x+2,p.y),one(p.x+3,p.y)); }`

export class Film {
  /** Straight to the screen; and the same added to the sum. */
  readonly lens: THREE.ShaderMaterial
  private part: THREE.ShaderMaterial
  private quad = new FullScreenQuad()
  private sum = new THREE.WebGLRenderTarget(2, 2, hdr)
  /** The light of all moments, before it is developed. */
  private light = new THREE.WebGLRenderTarget(2, 2, hdr)
  private add: THREE.ShaderMaterial
  private half = [new THREE.WebGLRenderTarget(2, 2, hdr), new THREE.WebGLRenderTarget(2, 2, hdr)]
  private soft = new THREE.WebGLRenderTarget(2, 2, hdr)
  private spread = pass(SPREAD, { t: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uEyeAt: { value: new THREE.Vector3() }, uFocus: { value: 1 }, uOpen: { value: 0 } })
  private gather = pass(GATHER, { t: { value: null }, uReach: { value: new THREE.Vector2() } })
  private lay = pass(LAY, { t: { value: null }, tSoft: { value: null } })
  private print = pass(PRINT, { tSum: { value: null }, tFlat: { value: null }, uGrain: { value: 1 }, uTime: { value: 0 }, uFlat: { value: 0 }, uClear: { value: 0 } })
  private video = pass(PACK, { t: { value: null }, uSize: { value: new THREE.Vector2() }, uLine: { value: 0 } })
  private lut: THREE.Data3DTexture | null = null
  private blankLut = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1)

  constructor(private r: THREE.WebGLRenderer, private post: Post) {
    const own: Record<string, THREE.IUniform> = { uExposure: { value: 1 }, uTime: { value: 0 }, tLut: { value: this.blankLut } }
    for (const k of ['uContrast', 'uFade', 'uSat', 'uTemp', 'uTint', 'uSplit', 'uLut', 'uWide', 'uAberr', 'uVig', 'uGrain', 'uSharp', 'uHolo', 'uLines', 'uGlitch', 'uCover', 'uBars', 'uClear', 'uBack', 'uPart']) own[k] = { value: 0 }
    for (const k of ['uShadow', 'uLight', 'uHoloCol', 'uCoverCol', 'uBackCol']) own[k] = { value: new THREE.Color() }
    own.uPix = { value: new THREE.Vector2() }
    this.blankLut.needsUpdate = true
    const u = { ...THREE.UniformsUtils.clone(LENS.uniforms), ...own }, make = (o: THREE.ShaderMaterialParameters) => new THREE.ShaderMaterial({ vertexShader: LENS.vertexShader, fragmentShader: LENS.fragmentShader, uniforms: u, defines: { STUDIO: 1 }, depthTest: false, depthWrite: false, toneMapped: false, ...o })
    this.lens = make({ blending: THREE.NoBlending })
    this.add = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'uniform sampler2D t; uniform float uK; varying vec2 vUv; void main(){ gl_FragColor=texture2D(t,vUv)*uK; }', uniforms: { t: { value: null }, uK: { value: 1 } }, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor })
    this.part = make({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor })
  }
  /** Add one moment's light to the sum: a part in `parts`, the `part`th. */
  expose(scene: THREE.Scene, cam: THREE.PerspectiveCamera, k: Take, sharp: number, part: number, parts: number) {
    if (part === 0) { this.fit(this.light); this.wipe(this.light) }
    this.post.expose(scene, cam)
    const from = k.s.dof > 0.002 ? this.blur(this.post.target, cam, k.s.dof, sharp) : this.post.target
    this.add.uniforms.t.value = from.texture; this.add.uniforms.uK.value = 1 / parts
    this.r.autoClear = false; this.step(this.add, this.light); this.r.autoClear = true
  }
  /** Glow and colour for the light added up, with the lens as it is set. */
  settle() {
    this.fit(this.sum); this.wipe(this.sum)
    this.lens.uniforms.tDiffuse.value = this.light.texture
    this.post.develop(this.light, this.part, this.sum)
  }
  private fit(t: THREE.WebGLRenderTarget) { if (t.width !== this.size[0] || t.height !== this.size[1]) t.setSize(this.size[0], this.size[1]) }

  /** Everything it draws with, for building the shaders ahead of time. */
  get cast() { const g = new THREE.PlaneGeometry(2, 2); return new THREE.Group().add(...[this.lens, this.add, this.spread, this.gather, this.lay, this.print, this.video].map((m) => new THREE.Mesh(g, m))) }

  /** A .cube colour table, as its numbers: `n` a side, red fastest. */
  grade(cube: { n: number; rgb: Float32Array } | null) {
    this.lut?.dispose(); this.lut = null
    if (cube) {
      const { n, rgb } = cube, d = new Uint8Array(n * n * n * 4)
      for (let i = 0; i < n * n * n; i++) { for (let j = 0; j < 3; j++) d[i * 4 + j] = Math.max(0, Math.min(255, Math.round(rgb[i * 3 + j] * 255))); d[i * 4 + 3] = 255 }
      const t = (this.lut = new THREE.Data3DTexture(d, n, n, n))
      t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true
    }
    this.lens.uniforms.tLut.value = this.lut ?? this.blankLut
  }

  /** Set the lens for a moment. `parts`: how many make up the frame, 0 for one that goes straight to the screen. */
  set(k: Take, W: number, H: number, parts: number) {
    const u = this.lens.uniforms, s = k.s, clear = k.style.back !== 'space'
    u.uExposure.value = 2 ** s.exposure; u.uContrast.value = s.contrast; u.uFade.value = s.fade; u.uSat.value = s.sat; u.uTemp.value = s.temp; u.uTint.value = s.tint; u.uSplit.value = s.split; u.uLut.value = this.lut ? s.lut : 0
    u.uWide.value = s.streak; u.uAberr.value = s.aberr; u.uVig.value = s.vignette; u.uSharp.value = s.sharp; u.uHolo.value = s.holo; u.uLines.value = s.lines; u.uGlitch.value = s.glitch; u.uCover.value = s.cover; u.uBars.value = s.bars
    u.uGlow.value = s.bloom * Post.glowing; u.uStreak.value = k.streak; u.uLeap.value = k.leap; u.uTunnel.value = k.tunnel; u.uFlash.value = k.flash; u.uRush.value = k.rush; u.uTime.value = k.t; u.uAspect.value = W / H; u.uPix.value.set(1 / W, 1 / H)
    u.uEye.value.set(0.5 + k.shift[0], 0.5 - k.shift[1])
    u.uShadow.value.copy(color(k.style.shadow)); u.uLight.value.copy(color(k.style.light)); u.uHoloCol.value.copy(color(k.style.holo)); u.uCoverCol.value.copy(color(k.style.cover)); u.uBackCol.value.copy(color(k.style.backColor))
    u.uClear.value = clear ? 1 : 0; u.uPart.value = parts ? 1 / parts : 0; u.uGrain.value = s.grain
    u.uBack.value = k.style.back === 'color' ? 1 : clear && !parts ? 2 : 0
    this.print.uniforms.uGrain.value = s.grain; this.print.uniforms.uTime.value = k.t
  }

  /** Room for the sum and the blur, device pixels. */
  resize(w: number, h: number) {
    this.size = [w, h]
    const m = this.post.mips[0], u = this.lens.uniforms
    u.uGlowPx.value.set(1 / m.width, 1 / m.height); u.tGlow.value = m.texture
  }
  private size = [2, 2]

  /** On the canvas, to look at. */
  show(from: THREE.WebGLRenderTarget) { const u = this.add.uniforms; u.t.value = from.texture; u.uK.value = 1; this.step(this.add, null) }
  /** For an encoder: `line` bytes a row, a multiple of eight. */
  pack(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, line: number) {
    const u = this.video.uniforms
    u.t.value = from.texture; u.uSize.value.set(from.width, from.height); u.uLine.value = line
    this.step(this.video, to); this.r.setRenderTarget(null)
  }

  private step(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.quad.render(this.r) }
  /** Put the picture out of focus where it should be. `open` is how wide, `at` the distance that stays sharp. */
  private blur(from: THREE.WebGLRenderTarget, cam: THREE.PerspectiveCamera, open: number, at: number) {
    const [w, h] = this.size, a = this.half[0], b = this.half[1], u = this.spread.uniforms
    for (const x of this.half) x.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    this.soft.setSize(w, h)
    u.t.value = from.texture; u.tDepth.value = from.depthTexture; u.uInv.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); u.uEyeAt.value.copy(cam.position); u.uFocus.value = at; u.uOpen.value = open * 2.2
    this.step(this.spread, a)
    const reach = 0.034 * (0.35 + 0.65 * open)
    this.gather.uniforms.t.value = a.texture; this.gather.uniforms.uReach.value.set((reach * h) / w, reach); this.step(this.gather, b)
    this.lay.uniforms.t.value = from.texture; this.lay.uniforms.tSoft.value = b.texture; this.step(this.lay, this.soft)
    return this.soft
  }

  /** Draw one moment: to the screen, or as one of the parts of a frame. `sharp`: how far off the focus is. `scene` null: inside hyperspace, where nothing outside is seen. */
  shoot(scene: THREE.Scene | null, cam: THREE.PerspectiveCamera, k: Take, sharp: number, part: number | null) {
    const open = k.s.dof, u = this.lens.uniforms
    u.tDiffuse.value = open > 0.002 ? this.soft.texture : this.post.target.texture
    if (part === 0) { this.fit(this.sum); this.wipe(this.sum) }
    this.post.render(scene, cam, { lens: part === null ? this.lens : this.part, to: part === null ? null : this.sum, through: open > 0.002 ? (from) => this.blur(from, cam, open, sharp) : undefined })
  }
  /** A sum of nothing, for graphics on their own. */
  empty() { this.fit(this.sum); this.wipe(this.sum) }
  private wipe(t: THREE.WebGLRenderTarget) { const r = this.r, was = r.getClearColor(new THREE.Color()).clone(), a = r.getClearAlpha(); r.setClearColor(0, 0); r.setRenderTarget(t); r.clear(); r.setClearColor(was, a) }
  /** Turn the sum into the frame. `flat`: the graphics, premultiplied. `to` null: the canvas. */
  develop(flat: THREE.Texture | null, clear: boolean, to: THREE.WebGLRenderTarget | null) {
    const u = this.print.uniforms
    u.tSum.value = this.sum.texture; u.tFlat.value = flat; u.uFlat.value = flat ? 1 : 0; u.uClear.value = clear ? 1 : 0
    this.step(this.print, to)
    this.r.setRenderTarget(null)
  }

  dispose() { for (const t of [this.sum, this.light, this.soft, ...this.half]) t.dispose(); for (const m of [this.lens, this.part, this.add, this.spread, this.gather, this.lay, this.print]) m.dispose(); this.lut?.dispose(); this.blankLut.dispose(); this.quad.dispose() }
}
