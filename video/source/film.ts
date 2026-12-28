import * as THREE from 'three'
import * as R from './rig.ts'
import { suns, sunAt } from './suns.ts'
import { worlds, EM, landings, type Board } from './worlds.ts'
import { badge, shine, glow } from './badge.ts'
import { search, jump, record, route, journey, pullback, browser, ending, gold, parked, sel, facts } from './late.ts'
const { g, at, out, inn, both, soft, land, lerp, clamp, rnd, say, card, note, pic, where, hud, world, EYE, W, H } = R
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0), IVORY = '#fff3dc', GOLD = '#ffd98a'
const pos = (n: string) => { const q = g.at.get(world(n).id); return V3(q.x, 0, q.z) }
const T = pos('Tatooine'), CORE = g.core.clone()
/** Between two camera places, in log distance: each zoom step takes equal time. */
function glide(p0: THREE.Vector3, t0: THREE.Vector3, p1: THREE.Vector3, t1: THREE.Vector3, e: number, turn = e) {
  const a = p0.distanceTo(t0), b = p1.distanceTo(t1), d = Math.exp(lerp(Math.log(a), Math.log(b), e)), w = (a - d) / (a - b)
  const D = p0.clone().sub(t0).normalize().lerp(p1.clone().sub(t1).normalize(), turn).normalize(), t = t0.clone().lerp(t1, w)
  return { p: D.multiplyScalar(d).add(t), t }
}
const hide = (o: THREE.Object3D, k: number, m: any = (o as any).material) => { o.visible = k > 0.003; for (const q of [m].flat()) q.opacity = k }
/** Words coming in one by one, each on its cue: up out of the dark and over onto their feet. */
function speak(s: R.Say, cues: number[], t: number, k = 1, o: { rise?: number; step?: number; ms?: number } = {}) {
  let i0 = 0, w0 = -1
  s.letters.forEach((l, i) => { if (l.word !== w0) { w0 = l.word; i0 = i } const c = cues[Math.min(l.word, cues.length - 1)] - 0.05 + (i - i0) * (o.step ?? 0.012), e = out(at(t, c, c + (o.ms ?? 0.42)), 4), h = (o.rise ?? 0.45) * s.size
    l.o.position.set(l.x, (1 - e) * -h, (1 - e) * h * 1.2); l.o.rotation.x = (1 - e) * 1.1; l.m.opacity = at(t, c, c + 0.15) * k })
  s.g.visible = k > 0.003
}

// ---------------------------------------------------------------- 1. the question
const solidWord = () => {
  const s = say('Tatooine', 330, { align: 'c', depth: 0.16, bevel: 0.012 })
  for (const l of s.letters) { const side = l.m.clone(); l.m.depthTest = l.m.depthWrite = side.depthTest = side.depthWrite = true; (l.o.children[0] as THREE.Mesh).material = [l.m, side]; (l as any).side = side; l.o.children[0].position.z = -0.16 * 330; (l.o.children[0] as THREE.Mesh).renderOrder = 2 }
  return s
}
const A = { l1: say('Could you find', 104, { align: 'c' }), l2: solidWord(), l3: say('on a map?', 104, { align: 'c' }), g: new THREE.Group() }
A.l1.g.position.y = 212; A.l2.g.position.y = -88; A.l3.g.position.y = -272
A.g.add(A.l1.g, A.l2.g, A.l3.g); hud.add(A.g)
const eyes = [3, 4].map((i) => A.l2.letters[i].x), ember = new THREE.Color('#ffb45e'), dusk = new THREE.Color('#2b1408'), ivory = new THREE.Color(IVORY), hot = new THREE.Color('#ffc988')
function question(t: number) {
  A.g.visible = t < 2.56; if (!A.g.visible) return
  const push = at(t, 1.72, 2.52), s = 1 + 0.05 * at(t, 0, 1.9) + 64 * inn(push, 5.2), dim = 1 - 0.75 * soft(at(t, 1.55, 2.0)), gone = 1 - at(s, 56, 64)
  A.g.position.z = EYE * (1 - 1 / s); A.g.position.x = 10 * soft(at(t, 2.1, 2.4))  // through the gap between the two o's
  speak(A.l1, [0.42, 0.53, 0.63], t, dim * (1 - at(s, 1.6, 3))); speak(A.l3, [1.47, 1.56, 1.61], t, dim * (1 - at(s, 1.6, 3)))
  A.l2.letters.forEach((l, i) => {
    const c = 0.82 + i * 0.032, e = out(at(t, c, c + 0.42), 4), eye = i === 3 || i === 4, back = soft(at(t, 1.75, 2.25)), lit = soft(at(t, 1.15, 1.75)), side = (l as any).side
    l.o.position.set(l.x + Math.sign(i - 3.5) * 56 * inn(push, 3), (1 - e) * -100, (1 - e) * 140); l.o.rotation.x = (1 - e) * 1.1
    // Lit from the front at first; then the suns are behind it, and only its edges catch them.
    l.m.color.copy(ivory).lerp(ember, eye ? lit * 0.9 : 0).lerp(dusk, back * (eye ? 0.94 : 0.97))
    side.color.copy(hot).multiplyScalar(eye ? 1 : lerp(0.45, 0.62, back)); l.m.opacity = side.opacity = at(t, c, c + 0.16) * gone
  })
}

// ---------------------------------------------------------------- 2. way out here
const F2 = CORE.clone().sub(T).setY(0).normalize(), RT = V3().crossVectors(F2, UP), rT = g.at.get(world('Tatooine').id).r
/** Beside Tatooine, looking past it at its suns: the world low on the right. */
const place = (d: number, side: number, up: number) => T.clone().addScaledVector(F2, -d * rT).addScaledVector(RT, side * rT).addScaledVector(UP, up * rT)
const near0 = { p: place(2.62, -0.84, 0.98), t: V3() }
near0.t.copy(near0.p).addScaledVector(F2, 1).addScaledVector(UP, -0.045)

const text = (s: string, font: string, color: string, w: number, h: number, base: number, track = 0) => { const m = note([{ text: s, font, color, y: base, track }], w, h); hud.add(m); return m }
const put = (m: THREE.Mesh, x: number, y: number, w: number, s = 1) => { m.scale.setScalar(s); m.position.set(x + (w / 2 - 6) * s, y, 0) }
const line = (w = 2, c = GOLD) => { const m = card(null as any, 1, w, { color: c }); hud.add(m); return m }
const ringM = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { r: { value: 1 }, k: { value: 0 }, w: { value: 2 }, a: { value: 1 } }, vertexShader: 'varying vec2 p; uniform float r; void main(){ p=position.xy*(r+12.); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,0.,1.); }', fragmentShader: 'varying vec2 p; uniform float r,k,w,a; void main(){ float d=abs(length(p)-r), an=atan(p.x,p.y)/6.28318+.5; gl_FragColor=vec4(1.,.85,.54,k*smoothstep(w,w-1.2,d)*step(an,a)); }' })
const pin = { name: text('Tatooine', '800 88px SG', IVORY, 520, 120, 86), fact: text('Outer Rim, 41,600 light-years from the centre', '600 33px LF', '#bfe0f7', 780, 60, 40), l: line(3), ring: new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ringM) }
hud.add(pin.ring)
function pinAt(t: number, q: THREE.Vector3, rad: number, k: number, small: number) {
  const e = out(at(t, 2.95, 3.4), 4), sx = q.x + rad * lerp(-0.30, 0.42, small), sy = q.y + rad * lerp(0.954, 0.92, small), s = lerp(1, 0.44, small)
  const ex = lerp(sx, lerp(64, sx + 20, small), e), ey = lerp(sy, lerp(218, sy + 27, small), e), len = Math.hypot(ex - sx, ey - sy)
  ringM.uniforms.r.value = rad + 7; ringM.uniforms.k.value = k * 0.9 * at(small, 0.05, 0.4); pin.ring.position.set(q.x, q.y, 0); pin.ring.visible = ringM.uniforms.k.value > 0.003
  hide(pin.l, k * e); pin.l.scale.x = Math.max(0.01, len); pin.l.position.set((sx + ex) / 2, (sy + ey) / 2, 0); pin.l.rotation.z = Math.atan2(ey - sy, ex - sx)
  hide(pin.name, k * at(t, 3.02, 3.2)); put(pin.name, ex + 4, ey + lerp(92, 34, small) - (1 - e) * 30, 520, s)
  hide(pin.fact, k * at(t, 3.51, 3.7) * (1 - at(small, 0.1, 0.5))); put(pin.fact, ex + 6 + (1 - out(at(t, 3.51, 3.9))) * 40, ey + 24, 780)
}

// ---------------------------------------------------------------- 3. the rest of the galaxy
const NAMES = ['Coruscant', 'Corellia', 'Kashyyyk', 'Hoth', 'Endor', 'Mustafar', 'Mandalore', 'Dantooine', 'Nal Hutta', 'Exegol', 'Jedha', 'Mon Calamari', 'Ryloth', 'Jakku'].filter(world)
const far = NAMES.map((n) => ({ m: text(n, '800 34px SG', IVORY, 300, 50, 36), p: pos(n) }))
const over = { t: V3(4, 0, 13), p: V3() }; over.p.copy(over.t).addScaledVector(V3(-0.10, 0.80, 0.60).normalize(), 250)
const over2 = { t: V3(2, 0, 12), p: V3() }; over2.p.copy(over2.t).addScaledVector(V3(0.06, 0.78, 0.62).normalize(), 236)

// ---------------------------------------------------------------- 4. the name
const held = new THREE.Group(); g.scene.add(held); held.add(badge); badge.renderOrder = 50
const wave = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 } }, vertexShader: 'varying vec2 p; void main(){ p=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 p; uniform float k; void main(){ float r=length(p), d=r-k; float a=exp(-pow(max(d,0.)*90.,2.))*exp(min(d,0.)*46.)*pow(1.-k,1.2)*step(.001,k); gl_FragColor=vec4(vec3(1.,.62,.26)*a*.9,1.); }' }))
wave.scale.setScalar(150); wave.position.copy(CORE).setY(0.5); wave.renderOrder = 30; g.scene.add(wave)
function name(t: number) {
  held.visible = t > 6.95 && t < 9.1; wave.visible = t > 7.46 && t < 8.6; if (wave.visible) (wave.material as any).uniforms.k.value = out(at(t, 7.46, 8.6), 2.2)
  if (t < 20 && badge.parent !== held) { held.add(badge); badge.visible = true; badge.traverse((o: any) => { o.renderOrder = 0; if (o.material) o.material.transparent = false }) }
  if (!held.visible) return
  held.position.copy(g.camera.position); held.quaternion.copy(g.camera.quaternion)
  const e = inn(at(t, 6.95, 7.5), 2.4), hit = t > 7.5 ? Math.exp(-(t - 7.5) * 9) * Math.sin((t - 7.5) * 38) : 0, go = inn(at(t, 8.52, 9.02), 3), D = 3
  // It drops in from beside your ear, stops dead, and leaves the same way.
  const z = lerp(-0.12, -D, e) - 0.05 * hit + (D - 0.05) * go
  badge.position.set(lerp(-0.4, 0, e) + 0.0 * go, lerp(0.95, 0.02, e) + 1.15 * go, z)
  badge.rotation.set(lerp(-1.0, 0, e) + 0.05 * Math.sin(t * 1.1) - 0.7 * go + 0.02 * hit, lerp(0.9, 0, e) + lerp(-0.20, 0.20, at(t, 7.5, 8.7)), lerp(0.35, 0, e)); badge.scale.setScalar(2.28)
  shine(lerp(0.20, 0.76, at(t, 7.4, 8.8)), 0.25 * Math.sin(t)); glow(0.03 + 0.30 * Math.exp(-Math.max(0, t - 7.5) * 4) * (t > 7.5 ? 1 : 0))
}

// ---------------------------------------------------------------- 5. fourteen hundred worlds
const F5 = over2.t.clone().sub(over2.p).normalize(), R5 = V3().crossVectors(F5, UP).normalize(), U5 = V3().crossVectors(R5, F5)
const board: Board = { o: over2.p.clone().addScaledVector(F5, 112).addScaledVector(U5, 5), x: R5, y: U5, z: F5.clone().negate() }
const wordsW = say('worlds', 150, { align: 'c' }); hud.add(wordsW.g)

let cam = { p: V3(), t: V3() }
/** Put the camera there now, so that what follows can ask where things are on the picture. */
function stand(c: { p: THREE.Vector3; t: THREE.Vector3; roll?: number; fov?: number }) { if (c.fov) g.fx.fov = c.fov; g.aim(c.p, c.t); if (c.roll) g.camera.rotateZ(c.roll); g.camera.fov = g.fx.fov; g.camera.updateProjectionMatrix(); g.camera.updateMatrixWorld() }
const hold = V3()
const S = [[-600, 268, 80], [-420, 196, 63]] as const
function early(t: number) {
  Object.assign(g.lay, { haze: 1, disc: 1, grid: 0, routes: 0, regions: 0, dim: 0, backdrop: 0 }); Object.assign(g.fx, { streak: 0, tunnel: 0, flash: 0, rush: 0, roll: 0, fov: 42 }); g.rise = 0; g.settled = 0; g.level = 1
  question(t)
  // One move from the first second to the seventh: drift, rise over the world, then all the way out.
  const k = at(t, 4.28, 6.62), e = both(k, 3.4), rise = out(at(t, 2.2, 4.4), 3)
  const a = { p: near0.p.clone(), t: near0.t.clone() }; a.p.addScaledVector(UP, (1 - rise) * 1.5 * rT).addScaledVector(F2, 0.2 * rT * at(t, 2.3, 4.4)); a.t.addScaledVector(UP, (1 - rise) * 1.5 * rT + 0.30 * (1 - rise))
  // Sinking into the plane of the galaxy while the question is asked; under way already in the first picture.
  const sink = 1 - soft(at(t, -1.1, 2.7)); for (const v of [a.p, a.t]) v.addScaledVector(UP, 9 * sink).addScaledVector(RT, -9 * sink)
  a.t.addScaledVector(UP, -0.24 * (1 - soft(at(t, -0.5, 1.4))))
  // From here on the world itself is what the camera turns about.
  const d0 = a.p.distanceTo(T), look = a.t.clone().sub(a.p).normalize().multiplyScalar(d0).add(a.p)
  const ov = soft(at(t, 6.0, 8.8)), O = { p: over.p.clone().lerp(over2.p, ov), t: over.t.clone().lerp(over2.t, ov) }
  cam = e <= 0 ? { p: a.p, t: look } : e < 1 ? glide(a.p, look, O.p, O.t, e, both(k, 2.4)) : O
  const fly = at(t, 9.6, 12.6)
  if (t > 8.8) { const d = 4 * at(t, 9.6, 10.75) + 92 * both(at(t, 10.7, 11.75), 2.6) + 5 * at(t, 11.4, 12.6); cam = { p: over2.p.clone().addScaledVector(F5, d).addScaledVector(U5, 5 * both(at(t, 10.7, 11.6))).addScaledVector(R5, 3 * Math.sin(fly * 3)), t: V3() }; cam.t.copy(cam.p).addScaledVector(F5, 100) }
  const away = soft(at(t, 8.7, 9.7)), dark = 1 - 0.86 * away
  g.lay.haze = lerp(0.8, 1, soft(at(t, 2.2, 3))) * lerp(1, 0.45, away); g.lay.disc = lerp(0.55, 1, soft(at(t, 2.2, 3))) * dark; g.level = dark
  g.lay.routes = g.lay.regions = soft(at(t, 5.0, 6.0)) * (1 - away); g.lay.grid = 0.55 * soft(at(t, 5.6, 6.6)) * (1 - away)
  g.fx.roll = 0.10 * Math.sin(Math.PI * k) * (1 - k)
  stand(jump(t, { ...cam, roll: g.fx.roll }))
  R.lens.a = 0.30 * soft(at(t, 11.2, 11.6)) * (1 - at(t, 12.5, 12.6)); R.lens.f = 60
  // light: from the suns, then from the core as on the map, then from over your shoulder
  const studio = soft(at(t, 8.8, 9.6)), dir = V3().addScaledVector(F5, -0.62).addScaledVector(U5, 0.62).addScaledVector(R5, -0.55).normalize()
  if (t < 7) R.uSun.value.set(...sunAt(F2, RT), 1 - soft(at(t, 4.9, 5.9))); else R.uSun.value.set(dir.x, dir.y, dir.z, studio)
  worlds(T, t < 6.6 ? lerp(34, 0, soft(at(t, 4.85, 5.65))) : 0, t > 8.5 ? t : null, board)

  const q = where(T), zoom = d0 / cam.p.distanceTo(T), home = soft(at(t, 2.05, 3.0)), back = at(t, 4.28, 4.9)
  S.forEach(([sx, sy, sr], i) => {
    const s1 = 1 + 0.05 * at(t, 0, 1.9), on = soft(at(t, 1.12 + i * 0.1, 1.85))
    let x = lerp(eyes[i] * s1, sx, home), y = lerp((-88 + 330 * 0.262) * s1, sy, home) + Math.sin(home * Math.PI) * 60, rad = lerp(330 * 0.118 * s1, sr, home)
    if (back > 0) { x = q.x + (x - hold.x) * zoom; y = q.y + (y - hold.y) * zoom; rad *= zoom }
    suns.set(i, x, y, rad, on * (1 - at(back, 0.55, 1)), t)
  })
  if (back <= 0) hold.copy(q)
  const rad = (rT * H) / 2 / Math.tan((21 * Math.PI) / 180) / Math.sqrt(Math.max(1e-6, cam.p.distanceToSquared(T) - rT * rT)), leave = 1 - at(t, 6.95, 7.25)
  pinAt(t, q, Math.max(rad, 6), at(t, 2.9, 3) * leave, soft(at(t, 4.3, 5.1)))
  for (const [i, f] of far.entries()) { const c = where(f.p), s = 5.62 + 0.024 * i; hide(f.m, at(t, s, s + 0.22) * leave * 0.95); put(f.m, c.x + (NAMES[i] === 'Endor' ? -106 : 12), c.y + 3 - (1 - out(at(t, s, s + 0.4))) * 14, 300) }
  name(t)
  const pushed = 112 / Math.max(8, board.o.clone().sub(cam.p).dot(F5)); wordsW.g.position.set(0, -330 * pushed, 0); wordsW.g.scale.setScalar(pushed)
  speak(wordsW, [10.35], t, 1 - at(pushed, 1.5, 2.6), { step: 0.02 }); if (t < 10.2) wordsW.g.visible = false
}
const firstHalf: THREE.Object3D[] = [A.g, pin.name, pin.fact, pin.l, pin.ring, ...far.map((f) => f.m), wordsW.g, held, wave, suns.mesh]
R.film((t) => {
  R.lens.a = 0; R.show.screen = false
  if (t < 14.7) parked()
  if (t < 12.74) { sel(null); early(t) } else {
    for (const o of firstHalf) o.visible = false
    Object.assign(g.lay, { haze: 1, disc: 1, grid: 0.4, routes: 1, regions: 0.8, dim: 0, backdrop: 0 }); Object.assign(g.fx, { streak: 0, tunnel: 0, flash: 0, rush: 0, roll: 0, fov: 42 }); g.rise = 0; g.settled = 0; g.level = 1; R.uSun.value.w = 0
    worlds(T, 0, null); const none = { p: V3(0, 300, 200), t: V3() }
    if (t > 18.9) g.lay.grid = lerp(0.4, 1, at(t, 19, 20))
    g.lay.routes = 1 - 0.88 * (soft(at(t, 16.9, 17.2)) - soft(at(t, 18.15, 18.6)))  // on the fast run only the route itself
    stand(t < 14.92 ? jump(t, none) : t < 18.62 ? route(t) : pullback(t)); if (t >= 14.92) gold(t)
  }
  search(t); record(t); journey(t); browser(t); ending(t)
})
/** How many moments make one picture: more where things move fast. */
const busy = [[1.9, 2.6, 24], [4.45, 4.9, 22], [4.9, 6.3, 64], [6.95, 7.7, 20], [8.5, 10, 16], [10.7, 12.4, 28], [12.4, 13.2, 18], [13.2, 13.75, 48], [14.6, 15.02, 110], [15.02, 15.4, 48], [16.9, 18.4, 72], [18.4, 19.95, 40], [21.1, 22.8, 18]]
const n = (t: number) => busy.find(([a, b]) => t >= a && t <= b)?.[2] ?? 11
;(window as any).film = { ...R, n, facts, landings }
