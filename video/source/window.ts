// The map as people get it: a browser window, with the site's own panels floating a little above the glass.
import * as THREE from 'three'
import { card, note, pic, screen, say } from './rig.ts'
export const VW = 1360, VH = 765, BAR = 72
export const win = new THREE.Group()
const box = (w: number, h: number, r: number, frag: string, u: Record<string, THREE.IUniform> = {}) => new THREE.Mesh(new THREE.PlaneGeometry(w + 2, h + 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { k: { value: 1 }, s: { value: new THREE.Vector2(w, h) }, r: { value: r }, ...u }, vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `varying vec2 p; uniform vec2 s; uniform float k,r; float bx(vec2 q,vec2 b,float r){ vec2 d=abs(q)-b+r; return length(max(d,0.))+min(max(d.x,d.y),0.)-r; } ${frag}` }))
// what is on the glass: the map, live
const glassU = { t: { value: screen }, round: { value: 0 } }
export const glass = box(VW, VH + BAR, 16, `uniform sampler2D t; uniform float round; void main(){ vec2 q=p+vec2(0.,${BAR / 2}.); float d=bx(p,s*.5,r*round); vec2 u=q/vec2(${VW}.,${VH}.)+.5; if(d>.6) discard; vec3 c=u.y<=1.?texture2D(t,clamp(u,0.,1.)).rgb:mix(vec3(.105,.115,.145),vec3(.135,.148,.182),(u.y-1.)*${(VH / BAR).toFixed(2)}); c=mix(c,vec3(.55,.62,.75),smoothstep(-1.6,-.2,d)*.55*round); gl_FragColor=vec4(c,k*smoothstep(.6,-.4,d)); }`, glassU)
export const setRound = (v: number) => { glassU.round.value = v }
export const shadow = box(VW * 1.35, (VH + BAR) * 1.5, 40, `void main(){ float d=bx(p,s*.5-vec2(230.,200.),30.); gl_FragColor=vec4(.05,.015,.03,k*.62*smoothstep(190.,-60.,d)); }`); shadow.position.set(20, -46, -30)
const T = (n: string) => pic(`/ui/${n}.webp`)
const L: Record<string, [number, number, number, number]> = await Promise.all(['home', 'hoth', 'route', 'search'].map((n) => fetch(`/ui/${n}.json`).then((q) => q.json()))).then((a) => Object.assign({}, ...a))
/** A captured layer, where it sits in the page (middle of the page is 0,0). */
export async function layer(n: string) { const [x, y, w, h] = L[n], m = card(await T(n), w, h); m.userData.home = new THREE.Vector3(x + w / 2 - VW / 2, VH / 2 - y - h / 2, 0); m.position.copy(m.userData.home); return m }
export const rects = L
const home = await Promise.all(['home-hud', 'home-ruler', 'home-deck', 'home-left', 'home-right', 'home-mark'].map(layer))
export const page = new THREE.Group(); page.position.y = -BAR / 2; page.add(...home)
export const over = home.map((m, i) => ({ m, z: [14, 34, 58, 84, 84, 46][i], d: [0, 0.10, 0.16, 0.24, 0.30, 0.05][i] }))
export const bar = new THREE.Group(); bar.position.y = VH / 2
const dot = (x: number, c: string) => { const m = new THREE.Mesh(new THREE.CircleGeometry(6.5, 32), new THREE.MeshBasicMaterial({ color: c, transparent: true, toneMapped: false, depthTest: false })); m.position.set(-VW / 2 + x, 0, 0); bar.add(m) }
dot(26, '#ff6159'); dot(48, '#ffbd2e'); dot(70, '#28c941')
/** The address, as a browser shows it. */
export function address(w = 660, h = 46, size = 27) {
  const g = new THREE.Group(), lit = { value: 0 }, b = box(w, h, h / 2, `uniform float lit; void main(){ float d=bx(p,s*.5,r); vec3 c=mix(vec3(.052,.060,.082),vec3(.10,.085,.06),lit); c=mix(c,mix(vec3(.30,.34,.42),vec3(1.,.80,.46),lit),smoothstep(-2.2,-.8,d)); gl_FragColor=vec4(c,k*smoothstep(.6,-.5,d)); }`, { lit })
  const u = note([{ text: 'galactic-atlas-ecru.vercel.app', font: `600 ${size}px LF`, color: '#f3f6fb', y: h / 2 + size * 0.35 }], w, h, 'center', false), n = document.createElement('canvas'); n.width = n.height = 72
  const x = n.getContext('2d')!; x.strokeStyle = x.fillStyle = '#9fb0c6'; x.lineWidth = 7; x.beginPath(); x.arc(36, 30, 13, Math.PI, 0); x.lineTo(49, 38); x.moveTo(23, 30); x.lineTo(23, 38); x.stroke(); x.fillRect(16, 34, 40, 28)
  const lt = new THREE.CanvasTexture(n); lt.colorSpace = THREE.SRGBColorSpace; const lock = card(lt, size, size); lock.position.set(-size * 7.45, 1, 0); u.position.x += size * 0.65
  g.add(b, u, lock); return { g, lit, fade: (k: number) => { (b.material as any).uniforms.k.value = k; (u.material as any).opacity = k; (lock.material as any).opacity = k } }
}
export const url = address(); bar.add(url.g)
win.add(shadow, glass, page, bar)
win.traverse((o) => { o.renderOrder = 10 }); shadow.renderOrder = 8; glass.renderOrder = 9
