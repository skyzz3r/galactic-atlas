/** Checks of the studio's sums, which need no browser. Run by npm test, after the map's own. */
import assert from 'node:assert/strict'
import type { Lanes, Planet, RegionShape } from '../types.ts'
import { shortName } from '../regions.ts'
import { cutBetween, eyeOf, poseOf, takeAt, type Take } from './camera.ts'
import { course, long } from './course.ts'
import { subtitles } from './data.ts'
import { blank, col, ease, EASES, during, FRAMES, isKeyed, keyed, layer, LAYERS, num, read, val, type Ease, type LayerType, type Project } from './model.ts'
import { addShot, cast, JOINS, LOOKS, SHOTS, stand, start, swap, TEMPLATES, wear, type Ground, type Join } from './recipes.ts'
import { fromLink, isLink, toLink } from './shelf.ts'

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
    assert.deepEqual(read({ ...blank(), layers: [{ ...l, type: 'event', p: { of: 'fly', ship: 'cruiser' } }] }).layers[0].p, { of: 'fly' }, 'a ship that is gone')
    assert.equal(odd.cam.length, 1); assert.equal(odd.layers.length, 1); assert.equal(odd.layers[0].in.k, 'fade'); assert.deepEqual(odd.scene, { exposure: 1 }); assert.ok(odd.w <= 8192 && odd.fps >= 1 && odd.dur > 0)
    for (const t of Object.keys(LAYERS) as LayerType[]) for (const f of LAYERS[t].fields) assert.ok(f.d !== undefined && !isKeyed(f.d), `${t}.${f.k}`)
    for (const k of LOOKS) assert.deepEqual(read(JSON.parse(JSON.stringify(wear(blank(), k)))).scene, wear(blank(), k).scene, k.k)
  })

  test('what a project says is only taken over where it makes sense', () => {
    for (const t of TEMPLATES) { const p = JSON.parse(JSON.stringify(start(t, blank(), g, { id: id('Hoth'), to: id('Naboo'), route: 1, region: 'Core' }))) as Project; for (const k of p.cam) k.on ??= null; assert.deepEqual(JSON.parse(JSON.stringify(read(p))), p, t.k) }
    const evil = 'url(https://example.com/x)', q = read({ ...blank(), cam: [{ t: 0, pose: blank().cam[0].pose, via: { k: 'route', n: 'x', chase: {} }, on: 'x' }], style: { cover: evil, laneColor: evil, rate: '9', back: 'odd', spot: { ids: ['x', 3], regions: 7 } }, worlds: { 3: { c: [evil, evil, evil, evil], a: evil, size: 2 }, x: {} }, marks: [{ t: 1, name: {} }],
      layers: [{ ...layer('text', 0, 1), p: { text: { a: 1 }, color: evil, size: [{ t: 0, v: 'x' }], nothing: 1, caps: true } }, { ...layer('pin', 0, 1), p: { at: { id: evil }, accent: [{ t: 0, v: evil }] } }] })
    assert.ok(!JSON.stringify(q).includes('url(')); assert.deepEqual(q.layers[0].p, { caps: true }); assert.deepEqual(q.worlds, { 3: { size: 2 } }); assert.deepEqual(q.style.spot, { regions: [], ids: [3] }); assert.ok(!q.cam[0].via && q.cam[0].on === null)
  })

  test('a film about one world becomes the same film about another', () => {
    const [a, b] = [id('Tatooine'), id('Coruscant')], about = { to: id('Hoth'), route: 1, region: 'Core' }
    for (const t of TEMPLATES.filter((x) => x.needs[0] === 'world')) {
      const p = start(t, blank(), g, { ...about, id: a }), want = start(t, blank(), g, { ...about, id: b }), q = swap(p, g, a, b), text = JSON.stringify(q.layers) + q.name
      assert.ok(!/Tatooine/i.test(text), `${t.k}: ${text.slice(0, 300)}`); assert.ok(!cast(q).includes(a), t.k); assert.equal(q.name, want.name)
      assert.deepEqual(q.layers.map((l) => [l.p.text, l.p.at, l.p.region]), want.layers.map((l) => [l.p.text, l.p.at, l.p.region]), t.k)
      // The camera ends up where the template itself would have put it. "Where is it?" frames the world together with the Core, which no swap can know.
      if (t.k !== 'where') for (let x = 0; x <= p.dur; x += p.dur / 7) { const u = takeAt(q, x, m), v = takeAt(want, x, m); assert.ok(Math.hypot(...u.eye.map((n, i) => n - v.eye[i])) < 0.02 * v.pose.d, `${t.k} at ${x}: ${u.eye} not ${v.eye}`) }
    }
    // From the Core outwards: "light years from the Core" has to stay.
    const far = swap(start(TEMPLATES.find((x) => x.k === 'number')!, blank(), g, { ...about, id: b }), g, b, a); assert.equal(far.layers.find((l) => l.type === 'number')!.p.note, 'light years from the Core')
    // There and back is where it began.
    const p = start(TEMPLATES[0], blank(), g, { ...about, id: a }), r = swap(swap(p, g, a, b), g, b, a)
    r.cam.forEach((k, i) => assert.ok(Math.abs(k.pose.d - p.cam[i].pose.d) < 1e-6 && Math.abs(Math.sin(k.pose.az) - Math.sin(p.cam[i].pose.az)) < 1e-6)); assert.ok(stand(g, p, a).d > 0)
  })

  test('subtitles run in order, with the names of worlds and not of layers', () => {
    const p = start(TEMPLATES[0], blank(), g, { id: id('Hoth'), to: null, route: 1, region: 'Core' }), s = subtitles(p, 0, p.dur, (i) => planets.find((x) => x.id === i)?.name)
    assert.ok(/^1\n00:00:0\d,\d{3} --> 00:00:\d\d,\d{3}\nHoth\n/.test(s), s.slice(0, 80)); assert.ok(!/Callout|Facts/.test(s)); assert.ok(s.includes(shortName('Outer Rim Territories')))
  })
}

/** The same project comes out of a link as went in, and a bad link says so. */
export async function links(planets: Planet[], lanes: Lanes, regions: RegionShape[], core: [number, number]) {
  const g: Ground = { planets, lanes, regions, core, radius: () => 0.33 }, id = (n: string) => planets.find((p) => p.name === n)!.id, plainly = (p: Project) => JSON.parse(JSON.stringify({ ...p, id: 0, layers: p.layers.map((l) => ({ ...l, id: 0 })) }), (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)) as object
  let longest = 0
  for (const t of TEMPLATES) {
    const p = read(JSON.parse(JSON.stringify(wear(start(t, blank(), g, { id: id('Mon Calamari'), to: id('Naboo'), route: 1, region: 'Core' }), LOOKS[1])))), hash = await toLink(p), q = await fromLink(hash)
    assert.ok(isLink(hash) && /^#studio=[\w-]+$/.test(hash)); assert.notEqual(q.id, p.id); assert.deepEqual(plainly(q), plainly(p), t.k); longest = Math.max(longest, hash.length)
  }
  assert.ok(longest < 1900, `a template takes ${longest} characters: too long for a chat message`)
  // The visitor's own files stay behind, everything else goes along.
  const own = read({ ...blank(), style: { lut: 'abc12345' }, sounds: [{ id: 'a', name: 'voice', src: 'abc12345', start: 0, end: 3 }], layers: [{ ...layer('image', 0, 1), p: { src: 'abc12345', size: 300 } }, { ...layer('text', 0, 1), p: { text: 'Größe 🚀', font: 'own:abc12345:Mine' } }] }), q = await fromLink(await toLink(own))
  assert.equal(q.sounds.length, 0); assert.equal(q.style.lut, null); assert.deepEqual(q.layers.map((l) => l.p), [{ size: 300 }, { text: 'Größe 🚀' }])
  const good = await toLink(own)
  for (const bad of ['#studio=', '#studio=!!', good.slice(0, 60), good.slice(0, -9), '#studio=AAAA']) await assert.rejects(fromLink(bad), /link/, bad)
  // Sixty megabytes of nothing, packed small.
  const bomb = new Uint8Array(await new Response(new Blob([new Uint8Array(6e7)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())
  await assert.rejects(fromLink('#studio=' + Buffer.from(bomb).toString('base64url')), /link/)
}
