// The second half: type a world, jump to it, fly a trade route, and see where all of it lives.
import * as THREE from 'three'
import * as R from './rig.ts'
import { layer, rects, win, over as panels, setRound, shadow, url, address, bar, glass, VH, BAR } from './window.ts'
import { dusk, evening } from './sky.ts'
import { badge, shine, glow } from './badge.ts'
import { buildRoute } from '@/galaxy/overlays.ts'
const { g, at, out, inn, both, soft, land, lerp, clamp, say, card, note, where, hud, world, planets, lanes, EYE, W, H } = R
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0), IVORY = '#fff3dc', GOLD = '#ffd98a'
const pos = (n: string) => { const q = g.at.get(world(n).id); return V3(q.x, 0, q.z) }
const hide = (o: THREE.Object3D, k: number, m: any = (o as any).material) => { o.visible = k > 0.003; m.opacity = k }
const text = (s: string, font: string, color: string, w: number, h: number, base: number, al: CanvasTextAlign = 'left') => { const m = note([{ text: s, font, color, y: base }], w, h, al); hud.add(m); return m }
for (const n of ['nu', 'hammerhead', 'u55', 'cr90']) (g.life.models as Map<string, unknown>).delete(n)
let chosen: string | null = null
export const sel = (n: string | null) => { if (n !== chosen) { chosen = n; g.select(n ? world(n) : null) } }
export type Cam = { p: THREE.Vector3; t: THREE.Vector3; roll?: number; fov?: number }
export function speak(s: R.Say, cues: number[], t: number, k = 1, step = 0.012) {
  let i0 = 0, w0 = -1
  s.letters.forEach((l, i) => { if (l.word !== w0) { w0 = l.word; i0 = i } const c = cues[Math.min(l.word, cues.length - 1)] - 0.05 + (i - i0) * step, e = out(at(t, c, c + 0.42), 4), h = 0.45 * s.size
    l.o.position.set(l.x, (1 - e) * -h, (1 - e) * h * 1.2); l.o.rotation.x = (1 - e) * 1.1; l.m.opacity = at(t, c, c + 0.15) * k })
  s.g.visible = k > 0.003 && t > cues[0] - 0.06
}

// ---------------------------------------------------------------- 6. type one in
const KEYS = [11.62, 11.77, 11.92, 12.07], ENTER = 12.36, typed = await Promise.all([0, 1, 2, 3, 4].map((i) => layer(`search-${i}`))), box = new THREE.Group()
typed.forEach((m, i) => { const [x, y, w, h] = rects[`search-${i}`]; m.position.set(x + w / 2 - 677.8, 710 - y - h / 2, 0); box.add(m) })
const caret = card(null as any, 1.7, 23, { color: '#ffffff' }), press = card(null as any, 281, 40, { color: '#ffffff', blending: THREE.AdditiveBlending }); caret.renderOrder = press.renderOrder = 3; box.add(caret, press); hud.add(box)
export function search(t: number) {
  box.visible = t > 11.2 && t < 12.62; if (!box.visible) return
  const e = out(at(t, 11.2, 11.72), 4), d = at(t, 11.5, 12.5), i = KEYS.filter((k) => k <= t).length, tap = t > ENTER ? Math.exp(-(t - ENTER) * 16) : 0, go = inn(at(t, 12.42, 12.62), 2.2)
  typed.forEach((m, j) => { m.visible = j === i; m.material.opacity = at(t, 11.2, 11.36) * (1 - at(go, 0.35, 0.9)) })
  // The list opens a little after the key, never before it.
  box.scale.setScalar(lerp(3.0, 4.0, e) + 0.42 * d - 0.09 * tap); box.rotation.set(lerp(-0.7, 0.16, e) - 0.06 * d, lerp(-0.95, -0.42, e) + 0.17 * d, lerp(0.16, 0.05, e))
  box.position.set(lerp(560, 150, e) - 90 * d, lerp(-900, -262, e) + 10 * d, lerp(-500, 0, e) + go * EYE * 0.93)
  caret.position.set(575.08 + (rects[`input-${i}`][0] - 575.08) * 1.62 - 677.8 + 3.6, 0, 0.5); caret.material.opacity = (Math.sin(t * 9) > -0.4 || t < 12.2 ? 1 : 0) * at(t, 11.4, 11.5) * (1 - at(go, 0.2, 0.5))
  press.position.set(0.5, 91, 0.6); hide(press, 0.55 * tap * (t > ENTER ? 1 : 0))
}

// ---------------------------------------------------------------- 7. there
const HO = pos('Hoth'), IN = 13.25, st = g.stand(world('Hoth')), sd = st.d * 0.74
export function jump(t: number, c: Cam): Cam {
  const fx = g.fx, go = at(t, 12.44, 12.74)
  if (t < IN) { const x = go; fx.streak = x ** 1.7; fx.fov = 42 + 46 * x ** 3; fx.flash = 0.75 * soft(at(t, 12.66, 12.74)) * (1 - at(t, 12.74, 13.0)) + 0.7 * soft(at(t, 13.14, IN)); fx.rush = x * x; fx.tunnel = soft(at(t, 12.72, 12.92)) } else {
    const s = (t - IN) * 1000, e = 1 - 2 ** (-9 * at(t, IN, IN + 1.5)); fx.tunnel = 1 - soft(at(s, 0, 150)); fx.flash = 0.7 * Math.max(0, 1 - s / 300) ** 1.5; fx.streak = Math.max(0, 1 - s / 330) ** 1.8; fx.fov = 42 + 44 * (1 - e); fx.rush = 0.8 * (1 - e) }
  g.post.lens.uniforms.uLeap.value = 3.6 * Math.max(0, t - 12.4)
  if (t < 12.74) return c
  sel('Hoth')
  const e = 1 - 2 ** (-9 * at(t, IN, IN + 1.1)), from = st.dir.clone().applyAxisAngle(UP, -0.55).addScaledVector(UP, -0.12).normalize(), drift = at(t, IN, 15)
  const D = from.lerp(st.dir, e).applyAxisAngle(UP, 0.16 * drift).normalize(), pan = inn(at(t, 14.62, 14.92), 2.6)
  const p = D.clone().multiplyScalar(sd * (1 - 0.06 * drift) * Math.exp(4.1 * (1 - e))).add(HO), look = HO.clone().sub(p).applyAxisAngle(UP, -1.25 * pan)
  return { p, t: p.clone().add(look), roll: -0.10 * pan }
}
const cards = { l: await layer('hoth-left'), r: await layer('hoth-right') }; hud.add(cards.l, cards.r)
export function record(t: number) {
  const pan = inn(at(t, 14.62, 14.92), 2.6)
  for (const [m, c, x, s, sc] of [[cards.l, 13.5, -615, -1, 1.5], [cards.r, 13.62, 640, 1, 1.42]] as const) {
    const e = land(at(t, c, c + 0.62), 1.1), d = at(t, 13.5, 15); m.visible = t > c && t < 14.93; if (!m.visible) continue
    m.material.opacity = at(t, c, c + 0.12); m.scale.setScalar(sc); m.rotation.set(0.03, lerp(s * -1.25, s * -0.30, e) + s * 0.07 * d, 0)
    m.position.set(x + s * (1 - e) * 460 - s * 16 * d - pan * 3300, -10 - s * 14 + 8 * Math.sin(t * 1.5 + s), lerp(260, 0, e) + 40 * d)
  }
}

// ---------------------------------------------------------------- 8. from the Core to the Outer Rim
const way = lanes.routes.find((q: any) => q.name === 'Corellian Run'), pts = way.pts as number[], M = pts.length / 2, cum = [0]
for (let i = 1; i < M; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]))
const LEN = cum[M - 1]
function raw(s: number) { const q = clamp(s, 0, LEN); let a = 0, b = M - 1; while (b - a > 1) { const m = (a + b) >> 1; if (cum[m] <= q) a = m; else b = m } const k = (q - cum[a]) / (cum[b] - cum[a] || 1), v = V3(lerp(pts[a * 2], pts[b * 2], k), 0, lerp(pts[a * 2 + 1], pts[b * 2 + 1], k)); return v }
const t0 = raw(3).sub(raw(0)).normalize(), t1 = raw(LEN).sub(raw(LEN - 3)).normalize()
const road = (s: number) => (s < 0 ? raw(0).addScaledVector(t0, s) : s > LEN ? raw(LEN).addScaledVector(t1, s - LEN) : raw(s))
/** The same road for a camera: bends averaged over w to either side. */
const ease = (s: number, w: number) => { const v = V3(); for (let i = -8; i <= 8; i++) v.add(road(s + (i / 8) * w)); return v.multiplyScalar(1 / 17) }
const ribbon: any = buildRoute(pts, 1); g.scene.add(ribbon.mesh); ribbon.mesh.visible = false
const model = (n: string, size: number) => { const q = g.life.models.get(n), m = new THREE.Mesh(q.geo, q.mat), h = new THREE.Group(); m.scale.setScalar(size); h.add(m); g.scene.add(h); h.visible = false; return h }
const fire = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, d = x.createRadialGradient(64, 64, 0, 64, 64, 64); d.addColorStop(0, 'rgba(255,255,255,1)'); d.addColorStop(0.18, 'rgba(170,215,255,.9)'); d.addColorStop(0.5, 'rgba(70,140,255,.22)'); d.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = d; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c) })()
const ships = [[0, 0, 0, 0.30], [-0.52, 0.10, -0.42, 0.25], [-0.62, 0.05, 0.46, 0.25], [-1.1, 0.26, -0.08, 0.22]].map(([a, u, s, z], i) => { const h = model('gr75', z), f = new THREE.Sprite(new THREE.SpriteMaterial({ map: fire, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); f.position.set(-0.42 * z, -0.03 * z, 0); f.scale.setScalar(z * 0.42); h.add(f); return { h, f, a, u, s, i } })
const X = V3(1, 0, 0)
const stops = way.stops.map((i: number) => { const p = planets[i]; let b = 0, bd = 1e9; for (let k = 0; k < M; k++) { const e = Math.hypot(pts[k * 2] - p.x, pts[k * 2 + 1] - p.z); if (e < bd) { bd = e; b = k } } return { s: cum[b], ly: p.distance, region: p.region.replace(' Territories', '').replace(' Region', '') } }).filter((q: any) => q.ly).sort((a: any, b: any) => a.s - b.s)
// Neighbours differ by a little either way; the figures only ever climb.
stops.reduce((m: number, q: any) => (q.ly = Math.max(m, q.ly)), 0)
const lyAt = (s: number) => { let i = 0; while (i < stops.length - 2 && stops[i + 1].s < s) i++; const a = stops[i], b = stops[i + 1]; return lerp(a.ly, b.ly, clamp((s - a.s) / (b.s - a.s || 1))) }
export const facts = { stops, ly: (t: number) => (t > 18.12 ? 45900 : Math.round(lyAt(Math.max(0, sShip(t))) / 100) * 100) }
const RUN0 = 17.0, RUN1 = 18.2
const sShip = (t: number) => -0.95 + 4.6 * both(at(t, 14.8, 17.6), 1.6) + (LEN - 5.4) * both(at(t, RUN0, RUN1), 2.7) + 0.6 * at(t, 18.0, 19.2)
export function route(t: number): Cam {
  const s = sShip(t), fast = Math.sin(Math.PI * at(t, RUN0, RUN1)) ** 1.2, away = (q: number) => -0.86 * (1 - soft(at(q, 0.5, 3.0)))
  sel(t < 17.45 ? 'Coruscant' : t > 17.9 ? 'Ryloth' : null)
  const F = ease(s + 1.4, 1.2).sub(ease(s - 0.2, 1.2)).normalize(), side = V3().crossVectors(F, UP)
  ships.forEach(({ h, f, a, u, s: w, i }) => { const q = s + a, d = ease(q + 0.5, 0.7).sub(ease(q - 0.5, 0.7)).normalize(), sd2 = V3().crossVectors(d, UP), wob = Math.sin(t * 1.7 + i * 2)
    h.visible = t > 14.7 && t < 19.4; h.position.copy(ease(q, 0.7)).addScaledVector(sd2, away(q) + w * (1 + 1.2 * fast)).addScaledVector(UP, 0.20 + u + 0.55 * fast + 0.012 * wob); h.quaternion.setFromUnitVectors(X, d); h.rotateX(0.10 * wob * (0.4 + fast) + (q < 3 ? -0.22 * Math.sin(Math.PI * at(q, 0.4, 3)) : 0)); f.material.opacity = 0.75 + 0.25 * Math.sin(t * 61 + i); f.scale.setScalar((0.062 + 0.05 * fast) * (1 + 0.1 * wob)) })
  const back = lerp(1.62, 1.36, at(t, 15, 17)) + 3.4 * fast, sc = s - back, C = ease(sc, 1.2 + 3 * fast).addScaledVector(side, away(sc) * 1.05 - 0.16 - 0.5 * fast).addScaledVector(UP, lerp(0.50, 0.38, at(t, 15, 16.6)) + 2.5 * fast + 0.12 * soft(at(t, 18, 18.8)))
  const L = ease(s + 1.1 + 7 * fast, 1.2 + 3 * fast).addScaledVector(side, away(s + 0.5) * 0.62).addScaledVector(UP, 0.10)
  const pan = 1 - out(at(t, 14.92, 15.42), 3.4), look = L.sub(C).applyAxisAngle(UP, 1.15 * pan)
  g.fx.rush = 0.75 * fast; g.fx.streak = 0.10 * fast
  ribbon.mesh.visible = t < 21.4; ribbon.u.uReveal.value = t > 17.9 ? 1e9 : Math.max(26 * inn(at(t, 15.35, 16.7), 1.6), s + 8 + 26 * at(t, RUN0, RUN0 + 0.3))
  return { p: C, t: C.clone().add(look), roll: 0.10 * pan - 0.05 * fast, fov: 42 + 20 * fast }
}
export const gold = (t: number) => { if (ribbon.mesh.visible) { ribbon.frame(g.pxAt(1), g.time); ribbon.u.uOpacity.value = t < 21.4 ? 1 : 0 } }
export const parked = () => { ribbon.mesh.visible = false; for (const q of ships) q.h.visible = false }
// the figures: light-years from the Core, and where that puts you
const figs = [0, 1, 2, 3, 4].map(() => { const s = say('0123456789', 158); hud.add(s.g); return s }), comma = say(',', 158), DW = 158 * 0.665; hud.add(comma.g)
const REG = [...new Set(stops.map((q: any) => q.region))] as string[], regs = REG.map((n) => text(n === 'Core' ? 'The Core' : n === 'Expansion' ? 'Expansion Region' : n, '800 74px SG', GOLD, 700, 100, 74)), cap = text('light-years from the centre', '600 34px LF', '#cfe6f8', 560, 60, 40)
const slip = await layer('route-left'); hud.add(slip)
export function journey(t: number) {
  const s = Math.max(0, sShip(Math.round(t * 60) / 60)), on = at(t, 15.3, 15.5) * (1 - at(t, 18.92, 19.12)), v = Math.round((t > 18.12 ? 45900 : lyAt(s)) / 100) * 100, x0 = -850, y0 = -352, str = String(v).padStart(5, ' '), e = out(at(t, 15.3, 15.75), 4), hit = t > 18.05 ? Math.exp(-(t - 18.05) * 9) : 0
  let x = x0 - (v < 1e4 ? DW : 0)
  figs.forEach((f, i) => { const d = str[i]; f.g.visible = on > 0.003 && d !== ' '; f.letters.forEach((l, j) => { const y = String(j) === d; l.o.visible = y; if (y) { l.o.position.x = 0; l.m.opacity = on } }); f.g.position.set(x + DW / 2, y0 - (1 - e) * 60, 0); f.g.scale.setScalar(1 + 0.06 * hit); x += DW; if (i === 1) { comma.g.position.set(x - 10, f.g.position.y, 0); x += 34 } })
  comma.g.visible = on > 0.003; comma.letters[0].m.opacity = on; comma.letters[0].o.position.x = 18
  hide(cap, on); cap.position.set(x0 + 280 - 2, y0 - 46, 0)
  // Named by the stop last passed; the two ends land on their words.
  let ri = 0; for (const q of stops) if (q.s <= s + 0.2) ri = REG.indexOf(q.region); if (t < 17.2) ri = 0; if (t > 17.74) ri = REG.length - 1
  const beat = ri === 0 ? at(t, 17.16, 17.22) * Math.exp(-Math.max(0, t - 17.2) * 7) : ri === REG.length - 1 ? Math.exp(-Math.max(0, t - 17.76) * 5) : 0
  regs.forEach((m, i) => { hide(m, i === ri ? on : 0); const z = 1 + 0.16 * beat; m.scale.setScalar(z); m.position.set(x0 + 344 * z, y0 + 156 + 6 * beat, 0) })
  const se = land(at(t, 15.42, 16.0), 0.9), sx = inn(at(t, 16.95, 17.25), 2); slip.visible = t > 15.42 && t < 17.26; slip.material.opacity = at(t, 15.42, 15.54) * (1 - at(sx, 0.4, 1)); slip.scale.setScalar(1.22); slip.rotation.set(0.02, lerp(-1.2, -0.30, se), 0); slip.position.set(650 + 300 * (1 - se) + 500 * sx, 150, 200 * (1 - se) + 500 * sx)
}

// ---------------------------------------------------------------- 9. free, in your browser
const HOME = { dir: V3(0, 0.83, 0.56).normalize(), dist: 332, target: V3(0, 0, 9) }
hud.add(win); win.visible = false
const f1 = say("It's free.", 150), f2 = say('It runs in', 104), f3 = say('your browser.', 104); for (const f of [f1, f2, f3]) { hud.add(f.g); f.g.traverse((o) => { o.renderOrder = 14 }) }
export function pullback(t: number): Cam {
  const a = route(Math.min(t, 18.95)), e = both(at(t, 18.62, 20.0), 3), T2 = pos('Ryloth'), p1 = HOME.target.clone().addScaledVector(HOME.dir, HOME.dist)
  const d0 = a.p.distanceTo(T2), look = a.t.clone().sub(a.p).normalize().multiplyScalar(d0).add(a.p), k0 = Math.log(d0), k1 = Math.log(HOME.dist), d = Math.exp(lerp(k0, k1, e)), w = (d - d0) / (HOME.dist - d0)
  const D = a.p.clone().sub(look).normalize().lerp(HOME.dir, both(at(t, 18.62, 19.9), 2.2)).normalize(), T3 = look.lerp(HOME.target, w)
  if (t > 19.2) sel(null)
  g.fx.rush = 0; return { p: D.multiplyScalar(d).add(T3), t: T3 }
}
export function browser(t: number) {
  const on = t > 18.9 && t < 21.75; win.visible = R.show.screen = on; dusk.visible = t > 18.9
  if (dusk.visible) {
    const n = soft(at(t, 21.5, 23.3)), sink = 10 * (t - 19) + 165 * soft(at(t, 21.3, 22.9)); evening.uT.value = t; evening.k.value = 1; evening.night.value = n; const pan = both(at(t, 21.05, 22.5), 2.2), hz = lerp(-300, -250, out(at(t, 18.9, 20.4), 3)) - 74 * pan; evening.hz.value = hz; evening.eye.value.set(40 + (t - 19) * 1.6 - 34 * pan, 18.6 + 1.4 * at(t, 19, 25), (t - 19) * 5)
    evening.a.value[0].set(-640 + 575 * pan, hz + 50 - sink, 84, 1); evening.a.value[1].set(-484 + 575 * pan, hz + 20 - sink * 0.95, 65, 1)
  }
  if (!on) { for (const f of [f1, f2, f3]) f.g.visible = false; return }
  // At first the glass is the whole picture. Then we step back from it.
  const e = both(at(t, 18.9, 19.95), 2.8), full = W / 1360, go = inn(at(t, 21.12, 21.75), 2.6), s = lerp(full, 0.76, e), sway = Math.sin((t - 19) * 0.9) * 0.03
  win.scale.setScalar(s); win.position.set(lerp(0, 335, e) + 260 * go, lerp((BAR / 2) * full, -6, e) + 7 * Math.sin(t * 1.6) * e - 1100 * go, lerp(0, 0, e) - 900 * go); win.rotation.set(lerp(0, 0.055, e) + 0.6 * go, lerp(0, -0.40, e) + sway * e + 0.05 * at(t, 20, 21.2), lerp(0, 0.012, e))
  setRound(at(e, 0.02, 0.2)); (shadow.material as any).uniforms.k.value = soft(e); bar.visible = e > 0.001
  panels.forEach(({ m, z, d }) => { const c = 19.42 + d, q = land(at(t, c, c + 0.5), 1.3); m.visible = t > c; m.material.opacity = at(t, c, c + 0.12); const h = m.userData.home; m.position.set(h.x, h.y - (1 - q) * 26, z * 0.55 + (1 - q) * 260) })
  url.lit.value = soft(at(t, 20.12, 20.3)); url.g.scale.setScalar(1 + 0.10 * Math.sin(Math.PI * at(t, 20.15, 20.55)))
  const gone = 1 - at(t, 21.02, 21.2); f1.g.position.set(-868, 168, 0); f2.g.position.set(-862, 10, 0); f3.g.position.set(-862, -98, 0)
  speak(f1, [19.0, 19.2], t, gone); speak(f2, [19.79, 19.89, 20.09], t, gone); speak(f3, [20.13, 20.23], t, gone)
}

// ---------------------------------------------------------------- 10. where first?
const q1 = say('Where are you', 176, { align: 'c' }), q2 = say('going first?', 176, { align: 'c' }), ask = new THREE.Group(); ask.add(q1.g, q2.g); q1.g.position.y = 150; q2.g.position.y = -45; hud.add(ask)
const line1 = say('Where are you going first?', 64, { align: 'c' }); hud.add(line1.g)
const home2 = address(760, 74, 38); hud.add(home2.g); home2.g.visible = false
const small = text('An unofficial fan project. Ship models by Daniel (GR-75) and ForkyForklift (Venator), adapted, CC BY 4.0', '600 23px LF', '#d9c3bd', 1300, 40, 28, 'center')
const halo = card(fire, 1500, 760, { blending: THREE.AdditiveBlending, color: '#ff9a4a' }); halo.renderOrder = 4; hud.add(halo)
export function ending(t: number) {
  const hit = 22.5, away = inn(at(t, 22.36, 22.56), 2)
  ask.visible = t > 21.6 && t < 22.6; if (ask.visible) { speak(q1, [21.76, 21.87, 21.92], t, 1 - at(away, 0.3, 1)); speak(q2, [22.0, 22.18], t, 1 - at(away, 0.3, 1)); ask.scale.setScalar(lerp(1, 0.40, away)); ask.position.y = -188 * away }
  const on = t > 22.0; halo.visible = line1.g.visible = home2.g.visible = on; hide(small, at(t, 23.35, 23.8) * 0.9 * (on ? 1 : 0)); small.position.set(0, -492, 0)
  if (!on) { if (badge.parent === hud) badge.visible = false; return }
  if (badge.parent !== hud) { hud.add(badge); badge.traverse((o: any) => { o.renderOrder = 20; if (o.material) o.material.transparent = true }) }
  const e = inn(at(t, 22.02, hit), 2.4), j = t > hit ? Math.exp(-(t - hit) * 9) * Math.sin((t - hit) * 38) : 0
  badge.visible = t > 22.02; badge.scale.setScalar(980); badge.position.set(lerp(-120, 0, e), lerp(620, 150, e), lerp(EYE * 0.97, 0, e) - 18 * j); badge.rotation.set(lerp(-1.0, 0, e) + 0.02 * j, lerp(0.8, 0, e) + lerp(-0.16, 0.12, at(t, hit, 25)), lerp(0.3, 0, e)); shine(lerp(0.18, 0.49, out(at(t, 22.4, 24.4), 2)), 0.2 * Math.sin(t)); glow(0.04 + 0.34 * (t > hit ? Math.exp(-(t - hit) * 4) : 0))
  hide(halo, t > hit - 0.05 ? 0.16 + 0.5 * Math.exp(-Math.max(0, t - hit) * 5) : 0); halo.position.set(0, 150, -10)
  const a = out(at(t, hit, hit + 0.4), 3); line1.g.position.set(0, -168 - 22 * (1 - a), 0); line1.letters.forEach((l) => { l.o.position.x = l.x; l.m.opacity = at(t, hit + 0.02, hit + 0.2) })
  const b = land(at(t, 22.98, 23.42), 1.2); home2.g.visible = t > 22.98; home2.fade(at(t, 22.98, 23.12)); home2.lit.value = 0.85; home2.g.position.set(0, -296 - (1 - b) * 60, 0); home2.g.scale.setScalar(lerp(0.86, 1, b))
}
