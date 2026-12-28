// The logo as a solid: the traced letters raised on a dark badge, in metal, under studio lights that move.
import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import { W as LW, H as LH, RIM, LETTERS } from '@/ui/logo.ts'
import { r } from './rig.ts'
const parse = (d: string) => new SVGLoader().parse(`<svg><path transform="scale(1,-1)" d="${d}"/></svg>`).paths.flatMap((p) => SVGLoader.createShapes(p))
const solid = (s: THREE.Shape[], depth: number, bevel: number, z: number) => { const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelOffset: -bevel * 0.7, bevelSegments: 6, curveSegments: 20 }); geo.translate(-LW / 2, LH / 2, z); return geo }
// A dark room with a few long soft lamps in it: what makes metal look like metal.
const room = new THREE.Scene(), lamp = (x: number, y: number, z: number, w: number, h: number, c: number, k: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m) }
room.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0a0705, side: THREE.BackSide })))
lamp(0, 17, 4, 24, 4, 0xffcf95, 4.6); lamp(-19, 2, 5, 3, 18, 0xffa95c, 4.2); lamp(19, -2, 6, 2.4, 20, 0xffb870, 3.6); lamp(4, -16, 6, 22, 2.5, 0xff7430, 3); lamp(-7, 3, 18, 1.5, 26, 0xfff0d8, 9); lamp(12, 8, 15, 0.8, 14, 0xbfdcff, 4)
const env = new THREE.PMREMGenerator(r).fromScene(room, 0.012).texture
const metal = new THREE.MeshPhysicalMaterial({ color: 0xd58a42, metalness: 1, roughness: 0.27, envMap: env, envMapIntensity: 1.15, clearcoat: 0.35, clearcoatRoughness: 0.18 })
const rim = metal.clone(); rim.roughness = 0.22; rim.color.set(0xe39a50)
const plate = new THREE.MeshPhysicalMaterial({ color: 0x120d0a, metalness: 0.85, roughness: 0.42, envMap: env, envMapIntensity: 0.55 })
// A worn, brushed surface: tiny scratches along the letters, in the roughness and the relief.
{ const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d')!; x.fillStyle = '#808080'; x.fillRect(0, 0, 1024, 1024); let s = 7; const q = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 9000; i++) { const v = 90 + q() * 90 | 0; x.strokeStyle = `rgba(${v},${v},${v},${0.10 + 0.25 * q()})`; x.lineWidth = 0.5 + q() * 1.4; const u = q() * 1024, w = q() * 1024, l = 20 + q() * 190; x.beginPath(); x.moveTo(u, w); x.lineTo(u + l, w + (q() - 0.5) * 9); x.stroke() }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 620, 1 / 620); t.anisotropy = 16; for (const m of [metal, rim, plate]) { m.bumpMap = t; m.bumpScale = m === plate ? 1.2 : 0.8 } metal.roughnessMap = rim.roughnessMap = t; metal.roughness = 0.5; rim.roughness = 0.42 }
export const badge = new THREE.Group(), inner = new THREE.Group(); badge.add(inner)
const outer = parse(RIM.outer), hole = parse(RIM.inner)
outer[0].holes = [new THREE.Path(hole[0].getPoints(60))]
inner.add(new THREE.Mesh(solid(parse(RIM.outer), 26, 4, -34), plate), new THREE.Mesh(solid(outer, 34, 7, -8), rim))
export const parts = (LETTERS as any[]).map((l) => { const m = new THREE.Mesh(solid(parse(l.d), 40, 8, -8), metal); inner.add(m); return m })
inner.scale.setScalar(1 / LW) // one unit wide
export const shine = (a: number, b = 0) => { for (const m of [metal, rim, plate]) m.envMapRotation.set(b, a, 0) }
export const glow = (k: number) => { for (const m of [metal, rim]) { m.emissive.set(0xff7a24); m.emissiveIntensity = k } }
