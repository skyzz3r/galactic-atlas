/** Checks of the studio's sums, which need no browser. Run by npm test, after the map's own. */
import assert from 'node:assert/strict'
import type { Lanes, Planet, RegionShape } from '../types.ts'
import { shortName } from '../regions.ts'
import { cutBetween, eyeOf, poseOf, takeAt, type Take } from './camera.ts'
import { course, long } from './course.ts'
import { subtitles } from './data.ts'
import { blank, col, ease, EASES, during, FRAMES, isKeyed, keyed, layer, LAYERS, num, read, val, type Ease, type LayerType, type Project } from './model.ts'
import { addShot, JOINS, LOOKS, SHOTS, start, TEMPLATES, wear, type Ground, type Join } from './recipes.ts'

export function check(test: (name: string, f: () => void) => void, planets: Planet[], lanes: Lanes, regions: RegionShape[], core: [number, number]) {
  const id = (n: string) => planets.find((p) => p.name === n)!.id, g: Ground = { planets, lanes, regions, core, radius: () => 0.33 }, m = { lanes, planets }
  const sound = (k: Take, why: string) => { for (const v of [...k.eye, ...k.at, k.roll, k.fov, k.streak, k.tunnel, k.flash, k.rush, k.leap, ...k.shift, ...Object.values(k.s)]) assert.ok(Number.isFinite(v), why); assert.ok(k.fov > 1 && k.fov < 130 && Math.hypot(k.eye[0] - k.at[0], k.eye[1] - k.at[1], k.eye[2] - k.at[2]) > 0.05, why) }

  test('every way of moving starts at the one key and ends at the other, and flowing never overshoots', () => {
    for (const e of Object.keys(EASES) as Ease[]) { if (e === 'flow') continue; assert.ok(Math.abs(ease(e, 0)) < 1e-6, e); assert.ok(Math.abs(ease(e, 1) - 1) < 1e-6, e) }
    const keys = [{ t: 0, v: 0, e: 'flow' as const }, { t: 1, v: 1, e: 'flow' as const }, { t: 3, v: 1.2, e: 'flow' as const }, { t: 4, v: 5 }]
    let last = -1
    for (let t = 0; t <= 4; t += 0.01) { const v = num(keys, t); assert.ok(v >= last - 1e-9 && v <= 5 + 1e-9, `at ${t}`); last = v }
    assert.equal(col([{ t: 0, v: '#000000', e: 'linear' }, { t: 1, v: '#ffffff' }], 0.5), '#808080')
    assert.equal(keyed(keyed(3, 1, 5), 1, 6).length, 1)
  })

  test('a view and its pose are the same thing said twice', () => {
    for (const [az, pol] of [[0, 0.9], [3, 1.4], [-2, 0.3], [9, 2]]) { const p = { x: 3, y: 1, z: -4, az, pol, d: 7, roll: 0, fov: 42 }, q = poseOf(eyeOf(p), [3, 1, -4], 0, 42, az); for (const k of ['az', 'pol', 'd'] as const) assert.ok(Math.abs(q[k] - p[k]) < 1e-9, k) }
  })

  test('every template, in every shape of frame, about any kind of place, gives a sound picture all the way', () => {
    const about = [['Tatooine', 'Hoth'], ['Coruscant', 'Alderaan'], ['Csilla', 'Coruscant'], ['Kaliida Nebula', 'Mon Calamari']]
    for (const f of FRAMES) for (const [a, b] of about) for (const t of TEMPLATES) {
      const p = start(t, { ...blank(), w: f.w, h: f.h }, g, { id: id(a), to: id(b), route: 1 + (a.length % 40), region: a === 'Csilla' ? 'Unknown Regions' : 'Hutt Space' }), why = `${t.k}, ${f.label}, ${a}`
      assert.ok(p.cam[p.cam.length - 1].t <= p.dur + 1e-6 && p.cam.every((k, i) => !i || k.t >= p.cam[i - 1].t), why)
      for (let i = 0; i <= 24; i++) sound(takeAt(p, (p.dur * i) / 24, m), why)
      for (const l of p.layers) { assert.ok(l.end > l.start && l.start < p.dur, `${why}: ${l.type}`); for (const k of Object.keys(l.p)) assert.ok(LAYERS[l.type].fields.some((x) => x.k === k), `${why}: ${l.type} has no ${k}`) }
      assert.deepEqual(read(JSON.parse(JSON.stringify(p))), JSON.parse(JSON.stringify(p)), `${why} changes when saved`)
    }
  })

  test('shots can follow one another by any join, and the camera only jumps where it is cut', () => {
    for (const join of Object.keys(JOINS) as Join[]) {
      let p: Project = blank()
      for (const s of SHOTS) { const t = p.cam.length === 1 ? 0 : p.dur; p = addShot({ ...p, dur: Math.max(t, 0.1) }, g, { id: id('Naboo'), to: null, route: 3, region: 'Core' }, s, join, t, s.len) }
      let was: Take | null = null
      for (let t = 0; t < p.dur; t += 1 / 60) {
        const k = takeAt(p, t, m); sound(k, `${join} at ${t}`)
        // Nothing in a sixtieth of a second may move by more than a good part of its distance.
        if (was && !cutBetween(p, was.t, t) && k.tunnel === 0 && was.tunnel === 0 && k.streak === 0 && was.streak === 0 && join !== 'whip') { const step = Math.hypot(k.eye[0] - was.eye[0], k.eye[1] - was.eye[1], k.eye[2] - was.eye[2]); assert.ok(step < 0.22 * was.pose.d + 0.05, `${join}: ${step.toFixed(2)} at ${t.toFixed(2)}, ${was.pose.d.toFixed(2)} off`) }
        was = k
      }
    }
  })

  test('the lanes lead from world to world, and straight is never longer', () => {
    const a = id('Tatooine'), b = id('Coruscant'), w = course(lanes, planets, [a, b]), s = course(lanes, planets, [a, b], true)
    assert.ok(w.length > 8 && long(w) >= long(s) - 1e-6 && long(w) < long(s) * 2.2, `${long(w)} against ${long(s)}`)
    for (const r of [w, s]) { const p = planets.find((x) => x.id === a)!, q = planets.find((x) => x.id === b)!; assert.ok(Math.hypot(r[0] - p.x, r[1] - p.z) < 0.03 && Math.hypot(r[r.length - 2] - q.x, r[r.length - 1] - q.z) < 0.03) }
    assert.equal(course(lanes, planets, []).length, 0)
  })

  test('layers know when they are up, and a broken file is mended or refused', () => {
    const l = layer('text', 2, 3, { size: [{ t: 0, v: 10 }, { t: 1, v: 20 }] }, { in: { k: 'fade', d: 1 }, out: { k: 'none', d: 1 } })
    assert.equal(during(l, 1.9), null); assert.equal(during(l, 5), null); assert.equal(during(l, 2.5)!.a, 0.5); assert.equal(during(l, 4.9)!.b, 0); assert.equal(val(l, 'size', 4), 20)
    assert.throws(() => read({})); assert.throws(() => read(null))
    const odd = read({ v: 1, cam: [{ t: 'x' }], layers: [{ type: 'nothing' }, { ...l, in: { k: 'odd', d: -4 } }], scene: { bloom: 'x', exposure: 1, nonsense: 3 }, w: 1e9, fps: 0, dur: -1 })
    assert.equal(odd.cam.length, 1); assert.equal(odd.layers.length, 1); assert.equal(odd.layers[0].in.k, 'fade'); assert.deepEqual(odd.scene, { exposure: 1 }); assert.ok(odd.w <= 8192 && odd.fps >= 1 && odd.dur > 0)
    for (const t of Object.keys(LAYERS) as LayerType[]) for (const f of LAYERS[t].fields) assert.ok(f.d !== undefined && !isKeyed(f.d), `${t}.${f.k}`)
    for (const k of LOOKS) assert.deepEqual(read(JSON.parse(JSON.stringify(wear(blank(), k)))).scene, wear(blank(), k).scene, k.k)
  })

  test('subtitles run in order, with the names of worlds and not of layers', () => {
    const p = start(TEMPLATES[0], blank(), g, { id: id('Hoth'), to: null, route: 1, region: 'Core' }), s = subtitles(p, 0, p.dur, (i) => planets.find((x) => x.id === i)?.name)
    assert.ok(/^1\n00:00:0\d,\d{3} --> 00:00:\d\d,\d{3}\nHoth\n/.test(s), s.slice(0, 80)); assert.ok(!/Callout|Facts/.test(s)); assert.ok(s.includes(shortName('Outer Rim Territories')))
  })
}
