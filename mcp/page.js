/**
 * The half of the MCP server that lives in the page: everything the tools do to the map and the studio.
 *
 * Vite serves it from the same modules the app runs on, so it reaches all of the engine and there is
 * nothing for it in the public site. Each function of `atlas` takes one object and gives back plain
 * data; what goes wrong is thrown as a sentence that says what to do instead.
 */
import { models } from '../src/galaxy/assets.ts'
import * as THREE from 'three'
import { REGION_ORDER, shortName } from '../src/regions.ts'
import { exitsOf, slug } from '../src/data/network.ts'
import { eyeOf, poseOf } from '../src/studio/camera.ts'
import { course, long } from '../src/studio/course.ts'
import * as data from '../src/studio/data.ts'
import { disk, folder } from '../src/studio/export/sink.ts'
import { extras } from '../src/studio/extras.ts'
import * as M from '../src/studio/model.ts'
import { cube } from '../src/studio/player.ts'
import * as R from '../src/studio/recipes.ts'
import { able, FORMATS, goodRate, render, still } from '../src/studio/render.ts'
import * as shelf from '../src/studio/shelf.ts'
import { store } from '../src/studio/store.ts'

const RAD = Math.PI / 180, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (ok, ms, else_) => { const end = performance.now() + ms; for (;;) { const v = ok(); if (v) return v; if (performance.now() > end) throw new Error(else_); await wait(50) } }
const n = (v, d = 3) => (typeof v === 'number' ? +v.toFixed(d) : v)
const json = (f) => fetch(`/data/${f}.json`).then((r) => r.json())
const [planets, lanes, regions] = await Promise.all(['planets', 'lanes', 'regions'].map(json))
const byId = new Map(planets.map((p) => [p.id, p])), at = new Map(planets.map((p, i) => [p.id, i]))

// -- finding things by the names people use -------------------------------------------------------

/** Nearest names first, for a question that had a typo in it. */
function like(list, q) {
  const grams = (s) => { const t = ` ${slug(s)} `, o = new Set(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o }, a = grams(q)
  return list.map((x) => { const b = grams(x); let c = 0; for (const g of a) if (b.has(g)) c++; return [c / (a.size + b.size - c), x] }).sort((x, y) => y[0] - x[0]).slice(0, 5).filter((x) => x[0] > 0.2).map((x) => x[1])
}
const none = (what, q, list) => { const l = like(list, String(q)); return new Error(`There is no ${what} called "${q}" on this map.${l.length ? ` Close to it: ${l.join(', ')}.` : ''}`) }
/** A world, by id, name, address or { id }. */
function world(q) {
  if (q && typeof q === 'object') q = q.id
  if (typeof q === 'number' || /^\d+$/.test(q)) { const p = byId.get(+q); if (!p) throw new Error(`There is no world with the id ${q}. Look it up with \`find\`.`); return p }
  const s = slug(String(q)), all = planets.filter((p) => slug(p.name) === s)
  if (all.length) return all[0]
  const twin = planets.find((p) => `${slug(p.name)}-${slug(p.grid)}` === s)
  if (!twin) throw none('world', q, planets.map((p) => p.name))
  return twin
}
function route(q) {
  const r = lanes.routes.find((x) => x.n === Number(q)) ?? lanes.routes.find((x) => slug(x.name) === slug(String(q))) ?? lanes.routes.find((x) => slug(x.name).includes(slug(String(q))))
  if (!r) throw none('trade route', q, lanes.routes.map((x) => x.name))
  return r
}
function region(q) {
  const r = REGION_ORDER.find((x) => slug(x) === slug(String(q)) || slug(shortName(x)) === slug(String(q)))
  if (!r) throw new Error(`There is no region called "${q}". There are: ${REGION_ORDER.join(', ')}.`)
  return r
}
const brief = (p) => ({ id: p.id, name: p.name, region: p.region, grid: p.grid, kind: p.kind ?? 'world', biome: p.look?.biome, fame: n(p.n, 2) })
/** x, z pairs to light years. */
const ly = (d) => Math.round(d * 500)

// -- the map and the studio take turns with the engine ----------------------------------------------

let kept = null
const open = () => document.querySelector('.studio[data-ready="true"]') && globalThis.studio
async function map() {
  await until(() => globalThis.galaxy, 60000, 'The map did not start.')
  if (open()) { kept = store.project; location.hash = '#'; await until(() => !document.querySelector('.studio'), 10000, 'The studio did not close.') }
  return globalThis.galaxy
}
async function studio() {
  if (open()) return globalThis.studio
  await until(() => globalThis.galaxy, 60000, 'The map did not start.')
  if (location.hash !== '#studio') location.hash = '#studio'
  const s = await until(open, 90000, 'The studio did not open.')
  if (kept) store.open(kept)
  kept = null
  return s
}
const busy = () => { if (job) throw new Error('A film is being made. Ask `export_status` how far it is, or stop it there.') }
/** For whatever touches the open project. */
const desk = async () => { busy(); return studio() }

// -- the project ------------------------------------------------------------------------------------

/** What `read` would not take, by its path. Two projects that say the same come out empty. */
function lost(a, b, path = '') {
  if (a === undefined || Object.is(a, b)) return []
  if (Array.isArray(a) && Array.isArray(b)) return a.length !== b.length ? [`${path}: ${a.length - b.length} of ${a.length} entries were not understood`] : a.flatMap((x, i) => lost(x, b[i], `${path}[${i}]`))
  if (a && b && typeof a === 'object' && typeof b === 'object') return Object.keys(a).flatMap((k) => (k in b || a[k] === undefined ? lost(a[k], b[k], path ? `${path}.${k}` : k) : [`${path ? `${path}.` : ''}${k}: ${JSON.stringify(a[k])?.slice(0, 80)} is not something that can be set here`]))
  return [`${path}: ${JSON.stringify(a)?.slice(0, 80)} became ${JSON.stringify(b)?.slice(0, 80)}`]
}
/** Make a version of the project, read it as a file would be read, and take it only if nothing got lost. */
function commit(f) {
  const raw = f(structuredClone(store.project))
  raw.cam = [...raw.cam].sort((a, b) => a.t - b.t)
  const p = M.read(raw), bad = lost(raw, p)
  if (bad.length) throw new Error(`Nothing was changed, because part of it was not understood:\n- ${bad.slice(0, 12).join('\n- ')}`)
  store.rest(); store.edit(() => p)
  return p
}
/** A layer's value as people write it: names of worlds, routes and regions become what the project holds. */
function field(type, k, v) {
  const f = M.fieldsOf(type).find((x) => x.k === k)
  if (!f) throw new Error(`A ${type} layer has no "${k}". It has: ${M.fieldsOf(type).map((x) => x.k).join(', ')}.`)
  const one = (x) => {
    if (x === null) return x
    switch (f.kind) {
      case 'world': return typeof x === 'object' && 'x' in x ? x : { id: world(x).id }
      case 'worlds': return x.map((y) => world(y).id)
      case 'route': return route(x).n
      case 'region': return region(x)
      case 'pick': if (!f.of.some(([y]) => y === String(x))) throw new Error(`"${k}" of a ${type} layer is one of: ${f.of.map(([y, l]) => `${y} (${l})`).join(', ')}.`); return String(x)
      case 'many': { const bad = x.filter((y) => !f.of.some(([z]) => z === y)); if (bad.length) throw new Error(`"${k}" does not know ${bad.join(', ')}. It takes: ${f.of.map(([y]) => y).join(', ')}.`); return x }
      case 'num': if (typeof x !== 'number') throw new Error(`"${k}" of a ${type} layer is a number, ${f.min} to ${f.max}${f.unit ? ` ${f.unit}` : ''}.`); return x
      case 'color': if (typeof x !== 'string' || !/^#[\da-f]{3,8}$/i.test(x)) throw new Error(`"${k}" of a ${type} layer is a colour like "#ffd21f".`); return x
      default: return x
    }
  }
  if (M.isKeyed(v)) { if (!f.anim) throw new Error(`"${k}" of a ${type} layer cannot change over time. Give one value.`); return keys(v.map((x) => ({ ...x, v: one(x.v) }))) }
  return one(v)
}
const keys = (v) => { for (const x of v) if (x.e !== undefined && !(x.e in M.EASES)) throw new Error(`"${x.e}" is no way to ease. There are: ${Object.keys(M.EASES).join(', ')}.`); return [...v].sort((a, b) => a.t - b.t) }
const fx = (v, d) => (v === undefined ? undefined : typeof v === 'string' ? { k: v, d } : { k: v.k, d: v.d ?? d })
const nameOf = (id) => byId.get(id)?.name
const angles = (v) => ({ azimuth: n(v.az / RAD, 1), height: n(90 - v.pol / RAD, 1), distance: n(v.d), roll: n(v.roll, 1), fov: n(v.fov, 1) })
function sum() {
  const p = store.project, sc = Object.fromEntries(Object.entries(p.scene).map(([k, v]) => [k, typeof v === 'number' ? n(v) : v]))
  return {
    name: p.name, size: `${p.w}x${p.h}`, fps: p.fps, seconds: n(p.dur),
    camera_keys: p.cam.length,
    camera: p.cam.map((k, i) => ({ i, t: n(k.t), via: k.via?.k ?? (i ? 'move' : undefined), ease: k.e, beside: k.on == null ? undefined : nameOf(k.on), x: n(k.pose.x), y: n(k.pose.y) || undefined, z: n(k.pose.z), ...angles(k.pose) })).filter((_, i, a) => a.length <= 24 || i < 3 || i > a.length - 4),
    layers: p.layers.map((l) => ({ id: l.id, type: l.type, title: M.titleOf(l, nameOf), start: n(l.start), end: n(l.end), off: l.off || undefined })),
    sounds: p.sounds.map((s) => ({ id: s.id, name: s.name, start: n(s.start), end: n(s.end) })), scene: sc, style: Object.fromEntries(Object.entries(p.style).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(M.STYLE[k]))),
    dressed: Object.keys(p.worlds).map((id) => nameOf(+id)), marks: p.marks.length ? p.marks : undefined, scripts: [...extras.keys()],
  }
}

/** A camera position from words: beside a world, over a route or a region, the whole galaxy, or anywhere. Angles in degrees. */
function pose(k, s, before) {
  const p = store.project, g = s.ground
  let v, on = null
  if (k.eye || k.at) {
    if (!k.eye || !k.at) throw new Error('`eye` and `at` go together: where the camera is, and what it looks at, each [x, y, z].')
    v = poseOf(k.eye, k.at, k.roll ?? 0, k.fov ?? 42, before?.az ?? 0); if (k.world !== undefined) on = world(k.world).id
    return { pose: v, on: on ?? s.player.stage.beside(v) }
  }
  if (k.world !== undefined) { on = world(k.world).id; v = R.stand(g, p, on, k.fill ?? 0.45) }
  else if (k.route !== undefined) v = R.over(p, route(k.route).pts)
  else if (k.region !== undefined) v = R.over(p, R.ringOf(g, region(k.region)))
  else if (k.galaxy || k.x === undefined) v = k.galaxy || !before ? R.home(p) : { ...before }
  else v = { ...M.HOME, x: k.x, z: k.z ?? 0, d: 20 }
  if (k.x !== undefined) v.x = k.x
  if (k.y !== undefined) v.y = k.y
  if (k.z !== undefined) v.z = k.z
  // The turn nearest to where it stood, unless the bearing was asked for: from 0 to 360 is once round.
  if (k.azimuth !== undefined) v.az = k.azimuth * RAD
  else { if (before) v.az = before.az + Math.atan2(Math.sin(v.az - before.az), Math.cos(v.az - before.az)); if (k.turn) v.az += k.turn * RAD }
  if (k.height !== undefined) v.pol = Math.min(3.12, Math.max(0.02, (90 - k.height) * RAD))
  if (k.distance !== undefined) v.d = Math.max(0.05, k.distance)
  if (k.roll !== undefined) v.roll = k.roll
  if (k.fov !== undefined) v.fov = k.fov
  return { pose: v, on: k.world === null ? null : on ?? s.player.stage.beside(v) }
}
function via(k) {
  const w = k.via ?? 'move'
  if (w === 'route') return { k: 'route', n: route(k.along).n, chase: k.chase ?? 0.8 }
  if (w === 'lanes') return { k: 'lanes', chase: k.chase ?? 0.8 }
  return ['dip', 'flash', 'whip'].includes(w) ? { k: w, d: k.lasts ?? (w === 'dip' ? 1 : 0.5) } : { k: w }
}
/** The studio's player, standing still, with no old complaints of scripts. */
const player = (s) => { failed.clear(); s.player.pause(); return s.player }
/** A script that fell over while drawing took itself out; whoever asked for the picture has to know. */
const sound = (more = '') => { const [bad] = failed; failed.clear(); if (bad) throw new Error(`The script "${bad[0]}" stopped: ${bad[1]}. It was taken out again.${more}`) }

// -- code of one's own ----------------------------------------------------------------------------

const failed = new Map(), Async = (async () => {}).constructor
const guard = (name, f) => f && ((...a) => { try { return f(...a) } catch (e) { extras.delete(name); failed.set(name, `${e?.message ?? e}`) } })
const curve = (pts) => { const c = [0]; for (let i = 2; i < pts.length; i += 2) c.push(c.at(-1) + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])); return { length: c.at(-1), at: (u) => { const d = Math.min(1, Math.max(0, u)) * c.at(-1); let i = 1; while (i < c.length - 1 && c[i] < d) i++; const k = (d - c[i - 1]) / (c[i] - c[i - 1] || 1); return [pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * k, 0, pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * k] } } }
/** What scripts and formulas are handed besides THREE. */
const kit = (s) => ({
  THREE, studio: s, galaxy: globalThis.galaxy, planets, lanes, regions, extras, model: M, recipes: R,
  world: (q) => { const p = world(q); return { ...p, y: 0, r: s.ground.radius(p.id), at: [p.x, 0, p.z] } },
  route: (q) => curve(route(q).pts), lanes_between: (...ids) => curve(course(lanes, planets, ids.map((x) => world(x).id))),
  pose: (k) => pose(k, s).pose, eyeOf, poseOf, ease: (k, e = 'soft') => M.ease(e, k), mix: (a, b, k) => (Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * k) : a + (b - a) * k),
  asset: async (id) => { const b = await shelf.asset(id); if (!b) throw new Error(`There is no file with the id ${id}. Add it with \`file_add\` first.`); return URL.createObjectURL(b) },
  texture: async (id) => { const b = await shelf.asset(id); if (!b) throw new Error(`There is no file with the id ${id}. Add it with \`file_add\` first.`); const t = new THREE.TextureLoader(); const x = await t.loadAsync(URL.createObjectURL(b)); x.colorSpace = THREE.SRGBColorSpace; return x },
  glb: async (id) => { const b = await shelf.asset(id); if (!b) throw new Error(`There is no file with the id ${id}. Add it with \`file_add\` first.`); return (await models.parseAsync(await b.arrayBuffer(), '')) },
})
async function compile(code, ...names) { try { return new Async(...names, code) } catch (e) { throw new Error(`The code does not parse: ${e.message}`) } }

// -- making files -----------------------------------------------------------------------------------

const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body }); if (!r.ok) throw new Error(await r.text()) }
/** The server's side of the disk, dressed as what a browser's own file picker gives. Like that one it writes in the order it was told: a size put into the header afterwards must not be overtaken by the header itself. */
const handle = (to, name = '') => ({ createWritable: async () => {
  let last = Promise.resolve()
  return {
    write: (d) => { const [at, x] = d instanceof Uint8Array ? [0, d] : [d.position, d.data]; return (last = last.then(() => post(`${to}?name=${encodeURIComponent(name)}&at=${at}`, x))) },
    close: () => last, abort: () => last.catch(() => {}),
  }
} })
const room = (to) => ({ getFileHandle: async (name) => handle(to, name), removeEntry: async () => {} })
let job = null
const b64 = (b) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(b) })
const no = (q, mine) => { throw new Error(`The project is not about ${world(q).name}. It is about: ${mine.map(nameOf).join(', ')}.`) }
const span = (o, p) => { const from = Math.max(0, o.from ?? 0), to = Math.min(p.dur, o.to ?? p.dur); if (!(to > from)) throw new Error(`From ${from} to ${to} s leaves nothing: the project is ${n(p.dur)} s long.`); return [from, to] }

const atlas = {
  // -- knowing ------------------------------------------------------------------------------------
  find({ query = '', kind = 'world', region: r, route: w, side, biome, near, limit = 20 }) {
    const q = slug(query), hit = (s) => !q || slug(s).includes(q)
    if (kind === 'route') return lanes.routes.filter((x) => hit(x.name)).slice(0, limit).map((x) => ({ n: x.n, name: x.name, main: x.main, stops: x.stops.length, from: planets[x.stops[0]]?.name, to: planets[x.stops.at(-1)]?.name }))
    if (kind === 'region') return REGION_ORDER.filter(hit).map((x) => ({ name: x, short: shortName(x), worlds: planets.filter((p) => p.region === x).length }))
    const stops = w === undefined ? null : new Set(route(w).stops), home = near === undefined ? null : world(near), rg = r === undefined ? null : region(r), far = (p) => Math.hypot(p.x - home.x, p.z - home.z)
    let all = planets.filter((p, i) => (!stops || stops.has(i)) && (!rg || p.region === rg) && (!side || p.side === side) && (!biome || p.look?.biome?.includes(biome)) && (hit(p.name) || (q.length > 2 && [p.climate, p.terrain, p.species, p.sector].some((x) => x && slug(x).includes(q)))))
    all.sort(home ? (a, b) => far(a) - far(b) : (a, b) => (slug(b.name) === q) - (slug(a.name) === q) || slug(b.name).startsWith(q) - slug(a.name).startsWith(q) || b.n - a.n)
    if (!all.length && q) throw none('world', query, planets.map((p) => p.name))
    return { found: all.length, worlds: all.slice(0, limit).map((p) => ({ ...brief(p), ...(home ? { light_years_away: ly(far(p)) } : {}) })) }
  },
  facts({ world: w, route: r, region: g, to }) {
    if (r !== undefined) { const x = route(r); return { n: x.n, name: x.name, main: x.main, light_years: ly(long(x.pts)), stops: x.stops.map((i) => ({ id: planets[i].id, name: planets[i].name, region: planets[i].region })) } }
    if (g !== undefined) { const x = region(g), all = planets.filter((p) => p.region === x).sort((a, b) => b.n - a.n); return { name: x, short: shortName(x), worlds: all.length, best_known: all.slice(0, 20).map((p) => p.name) } }
    if (w === undefined) throw new Error('Say what about: a `world`, a `route` or a `region`.')
    const p = world(w), i = at.get(p.id)
    if (to !== undefined) { const q = world(to), pts = course(lanes, planets, [p.id, q.id]), near = []; for (let j = 0; j < pts.length; j += 2) { const x = planets.find((o) => Math.hypot(o.x - pts[j], o.z - pts[j + 1]) < 0.02); if (x && near.at(-1) !== x.name) near.push(x.name) } return { from: p.name, to: q.name, straight_light_years: ly(Math.hypot(p.x - q.x, p.z - q.z)), along_the_lanes_light_years: ly(long(pts)), past: near } }
    const { look, px, py, gx, gy, gridAtlas, image, atlas: _, n: fame, ...rest } = p
    return { ...rest, fame: n(fame, 2), looks: look && { biome: look.biome, type: ['solid', 'gas giant', 'city world'][look.t], colours: look.c, air: look.a }, routes: lanes.routes.filter((x) => x.stops.includes(i)).map((x) => x.name), next_along_the_lanes: exitsOf(lanes, i).map((x) => planets[x.to].name) }
  },
  catalog({ part = 'overview', of } = {}) {
    if (part === 'layers') {
      const show = (f) => ({ k: f.k, label: f.label, kind: f.kind, default: f.d, ...(f.min !== undefined ? { range: [f.min, f.max] } : {}), ...(f.unit ? { unit: f.unit } : {}), ...(f.of ? { one_of: Object.fromEntries(f.of) } : {}), ...(f.anim ? { can_be_keyed: true } : {}), ...(f.when ? { only_when: f.when } : {}) })
      if (!of) return { types: Object.fromEntries(Object.entries(M.LAYERS).map(([k, l]) => [k, { label: l.label, group: l.group, fields: l.fields.map((f) => f.k).join(' ') }])), in_and_out: M.MOVES, more: 'Ask again with `of` set to a type for ranges, defaults and choices.' }
      if (!(of in M.LAYERS)) throw new Error(`There is no layer type "${of}". There are: ${Object.keys(M.LAYERS).join(', ')}.`)
      return { type: of, label: M.LAYERS[of].label, fields: M.LAYERS[of].fields.map(show) }
    }
    if (part === 'scene') return { scene: M.SCENE.map((x) => ({ k: x.k, label: x.label, group: x.g, range: [x.min, x.max], default: x.d, unit: x.unit, tip: x.tip })), style: M.STYLE, world_dress: { size: 'times its size', hide: 'true', name: 'another name', c: 'four colours: low, middle and high ground, sea', a: 'colour of its air, or ""', p: 'eight numbers 0..1: sea, ice, cloud, city, lava, crater, ring, roughness', t: '0 solid, 1 gas giant, 2 city world', density: 'number' } }
    return {
      templates: R.TEMPLATES.map((t) => ({ k: t.k, label: t.label, tip: t.tip, needs: t.needs })), shots: R.SHOTS.map((x) => ({ k: x.k, label: x.label, tip: x.tip, for: x.for, seconds: x.len })), joins: R.JOINS, looks: R.LOOKS.map((l) => ({ k: l.k, label: l.label })),
      how_much_map: R.AMOUNTS.map((x) => ({ k: x.k, label: x.label, tip: x.tip })), frames: M.FRAMES, eases: M.EASES, formats: Object.fromEntries(Object.entries(FORMATS).map(([k, f]) => [k, { label: f.label, file: f.ext, transparent: f.clear, tip: f.tip }])), layer_types: Object.keys(M.LAYERS), regions: REGION_ORDER,
    }
  },

  // -- the map -------------------------------------------------------------------------------------
  async map({ go, layers, brightness, glow, orbit, event, wait: pause }) {
    busy(); const g = await map()
    if (go !== undefined) {
      const [kind, q] = typeof go === 'string' ? ['any', go] : Object.entries(go)[0]
      let hash = '#'
      if (q !== 'galaxy') {
        const as = { world: () => { const p = world(q), first = planets.find((x) => x.name === p.name); return `#world/${slug(p.name)}${first === p ? '' : `-${slug(p.grid)}`}` }, route: () => `#route/${slug(route(q).name)}`, region: () => `#region/${slug(shortName(region(q)))}` }
        if (kind === 'any') { for (const f of [as.world, as.region, as.route]) try { hash = f(); break } catch { /* perhaps the next */ } if (hash === '#') throw none('world, region or route', q, [...planets.map((p) => p.name), ...REGION_ORDER, ...lanes.routes.map((x) => x.name)]) }
        else if (!as[kind]) throw new Error('`go` is a name, or one of { world }, { route }, { region }.')
        else hash = as[kind]()
      }
      if (location.hash !== hash && !(hash === '#' && !location.hash)) { location.hash = hash; await wait(120); g.hurry(); await until(() => !g.shot, 15000, 'The camera did not arrive.'); await wait(1500) }
    }
    for (const [k, v] of Object.entries(layers ?? {})) { const key = { labels: 'l', routes: 'r', regions: 'b', grid: 'g', haze: 's', bridge: 'v', life: 't' }[k]; if (!key) throw new Error(`The map has no layer "${k}". It has: labels, routes, regions, grid, haze, bridge, life.`); if (g.layers[k] !== v) dispatchEvent(new KeyboardEvent('keydown', { key })) ; await wait(30) }
    if (brightness !== undefined || glow !== undefined) g.setLook({ galaxy: brightness ?? g.level, bloom: glow ?? g.post.strength })
    if (orbit) {
      const target = g.controls.target.clone(), v = new THREE.Spherical().setFromVector3(g.camera.position.clone().sub(target))
      v.theta += (orbit.turn ?? 0) * RAD; if (orbit.height !== undefined) v.phi = Math.min(1.5, Math.max(0.05, (90 - orbit.height) * RAD)); v.radius *= orbit.zoom ? 1 / orbit.zoom : 1
      g.aim(new THREE.Vector3().setFromSpherical(v).add(target), target); g.wake()
    }
    if (event) { await until(() => event === 'pod' ? g.life.has('purrgil') : g.life.has('munificent'), 30000, 'The ships did not load.'); g.event(event) }
    await wait((pause ?? (event ? 3 : 0.8)) * 1000)
    return { at: location.hash || 'the whole galaxy', layers: { ...g.layers } }
  },

  // -- the project -----------------------------------------------------------------------------------
  async start({ template, world: w = 'Tatooine', to = 'Coruscant', route: r = 1, region: g, name, w: W, h: H, fps, look, seconds }) {
    const s = await desk(), t = R.TEMPLATES.find((x) => x.k === (template ?? 'empty'))
    if (!t) throw new Error(`There is no template "${template}". There are: ${R.TEMPLATES.map((x) => x.k).join(', ')}.`)
    const p = world(w), base = { ...store.project, w: W ?? 1920, h: H ?? 1080, fps: fps ?? 30 }
    let q = R.start(t, base, s.ground, { id: p.id, to: world(to).id, route: route(r).n, region: g === undefined ? p.region : region(g) })
    if (name) q = { ...q, name }
    if (seconds) q = { ...q, dur: seconds }
    if (look) q = R.wear(q, lookOf(look))
    store.open(M.read(q)); s.player.seek(0)
    return sum()
  },
  async project({ full } = {}) { await studio(); return full ? store.project : sum() },
  async layer_get({ ids }) { await studio(); return ids.map((id) => layerOf(id)) },
  async patch({ patch }) {
    await desk()
    const merge = (a, b) => (b && typeof b === 'object' && !Array.isArray(b) ? Object.entries(b).reduce((o, [k, v]) => { if (v === null && !(k in M.STYLE)) delete o[k]; else o[k] = merge(o[k], v); return o }, a && typeof a === 'object' && !Array.isArray(a) ? { ...a } : {}) : b)
    commit((p) => merge(p, patch)); return sum()
  },
  async undo({ steps = 1, redo = false } = {}) { await desk(); for (let i = 0; i < steps; i++) redo ? store.redo() : store.undo(); return sum() },
  async shot({ shot, world: w, to, route: r, region: g, join = 'cut', at: t, seconds, ...rest }) {
    const s = await desk(), x = R.SHOTS.find((y) => y.k === shot)
    if (!x) throw new Error(`There is no shot "${shot}". There are: ${R.SHOTS.map((y) => y.k).join(', ')}.`)
    if (!(join in R.JOINS)) throw new Error(`Shots are joined by one of: ${Object.keys(R.JOINS).join(', ')}.`)
    const p = store.project, last = p.cam.at(-1), id = w !== undefined ? world(w).id : last.on ?? world('Tatooine').id, a = { id, to: to === undefined ? null : world(to).id, route: r === undefined ? 1 : route(r).n, region: g === undefined ? byId.get(id).region : region(g) }
    if (x.for === 'route' && r === undefined) throw new Error('This shot needs a `route`.')
    const from = t ?? (p.cam.length > 1 ? last.t : 0)
    commit(() => R.addShot(p, s.ground, a, x, join, from, seconds ?? x.len)); return sum()
  },
  async camera({ keys: list, replace = true, seconds }) {
    const s = await desk()
    commit((p) => {
      const made = [], old = replace ? [] : p.cam
      let before = null
      for (const k of [...list].sort((a, b) => a.t - b.t)) {
        const prior = before ?? [...old].reverse().find((x) => x.t < k.t)?.pose ?? null, v = pose(k, s, prior)
        if (k.ease !== undefined && !(k.ease in M.EASES)) throw new Error(`"${k.ease}" is no way to ease. There are: ${Object.keys(M.EASES).join(', ')}.`)
        made.push({ t: k.t, ...v, e: k.ease ?? 'soft', ...(k.via && (made.length || old.length) ? { via: via(k) } : {}) }); before = v.pose
      }
      const cam = [...old.filter((k) => !made.some((m) => Math.abs(m.t - k.t) < M.SAME)), ...made]
      return { ...p, cam, dur: seconds ?? Math.max(p.dur, ...cam.map((k) => k.t)) }
    })
    return sum()
  },
  async camera_path({ code, from = 0, to, every = 0.25, replace = true, via: how }) {
    const s = await desk(), f = await compile(code, 't', 'k', 'lib'), lib = kit(s), end = to ?? store.project.dur, made = [], count = Math.max(1, Math.round((end - from) / every))
    if (count > 2000) throw new Error('That would be more than 2000 camera keys. Take a larger `every`, or a `script` with a `camera` function.')
    let before = null
    for (let i = 0; i <= count; i++) {
      const t = from + ((end - from) * i) / count, v = await f(t, i / count, lib)
      if (!v || typeof v !== 'object') throw new Error('The code has to return a camera: { eye: [x,y,z], at: [x,y,z], roll, fov } or the same words as a key of the `camera` tool.')
      const q = 'pol' in v ? { pose: { ...M.HOME, ...v }, on: s.player.stage.beside({ ...M.HOME, ...v }) } : pose(v, s, before)
      made.push({ t, ...q, e: 'flow', ...(i || !how ? {} : { via: via({ via: how }) }) }); before = q.pose
    }
    commit((p) => ({ ...p, cam: [...(replace ? [] : p.cam.filter((k) => k.t < from - 1e-6 || k.t > end + 1e-6)), ...made], dur: Math.max(p.dur, end) }))
    return { keys: made.length, from, to: end }
  },
  async layer({ id, type, start, end, seconds, name, in: a, out: b, fields = {}, off, index }) {
    await desk()
    let l = id === undefined ? null : layerOf(id)
    if (!l && !(type in M.LAYERS)) throw new Error(`Say what \`type\` of layer: ${Object.keys(M.LAYERS).join(', ')}.`)
    if (l && type && type !== l.type) throw new Error('A layer cannot become another type. Remove it and add a new one.')
    const from = start ?? l?.start ?? 0, till = end ?? (seconds !== undefined ? from + seconds : l ? l.end + from - l.start : store.project.dur)
    if (!(till > from)) throw new Error('A layer has to end after it starts.')
    for (const m of [a, b]) { const k = typeof m === 'string' ? m : m?.k; if (k !== undefined && !(k in M.MOVES)) throw new Error(`"${k}" is no way in or out. There are: ${Object.keys(M.MOVES).join(', ')}.`) }
    l ??= M.layer(type, from, till - from)
    const next = { ...l, start: from, end: till, name: name ?? l.name, in: fx(a, l.in.d) ?? l.in, out: fx(b, l.out.d) ?? l.out, p: { ...l.p } }
    if (off !== undefined) next.off = off
    for (const [k, v] of Object.entries(fields)) next.p[k] = field(l.type, k, v)
    commit((p) => { const was = p.layers.findIndex((x) => x.id === next.id), all = p.layers.filter((x) => x.id !== next.id); all.splice(index ?? (was < 0 ? all.length : was), 0, next); return { ...p, layers: all, dur: Math.max(p.dur, next.end) } })
    return layerOf(next.id)
  },
  async remove({ ids = [], camera_keys = [] }) {
    await desk(); const p = store.project
    for (const id of ids) if (![...p.layers, ...p.sounds].some((x) => x.id === id)) throw new Error(`Nothing in the project has the id "${id}".`)
    if (camera_keys.length >= p.cam.length) throw new Error('One camera key has to stay.')
    commit((q) => ({ ...q, layers: q.layers.filter((x) => !ids.includes(x.id)), sounds: q.sounds.filter((x) => !ids.includes(x.id)), cam: q.cam.filter((_, i) => !camera_keys.includes(i)) })); return sum()
  },
  async look({ look, map: how, scene = {}, style = {} }) {
    await desk()
    commit((p) => {
      if (look) p = R.wear(p, lookOf(look))
      if (how) { if (!R.AMOUNTS.some((x) => x.k === how)) throw new Error(`How much map is one of: ${R.AMOUNTS.map((x) => `${x.k} (${x.label})`).join(', ')}.`); p = R.amount(p, how) }
      const sc = { ...p.scene }
      for (const [k, v] of Object.entries(scene)) { if (!M.sceneProp.has(k)) throw new Error(`The picture has no number "${k}". It has: ${M.SCENE.map((x) => x.k).join(', ')}.`); if (v === null) delete sc[k]; else sc[k] = M.isKeyed(v) ? keys(v) : v }
      const st = { ...style }
      if (st.mood) st.mood = region(st.mood)
      if (st.spot) st.spot = { regions: (st.spot.regions ?? []).map(region), ids: (st.spot.worlds ?? st.spot.ids ?? []).map((x) => world(x).id) }
      const odd = Object.keys(st).filter((k) => !(k in M.STYLE)); if (odd.length) throw new Error(`There is no style "${odd[0]}". There are: ${Object.keys(M.STYLE).join(', ')}.`)
      return { ...p, scene: sc, style: { ...p.style, ...st } }
    }); return sum()
  },
  async dress({ world: w, reset, ...o }) {
    await desk(); const id = world(w).id
    commit((p) => { const all = { ...p.worlds }; if (reset) delete all[id]; if (Object.keys(o).length) all[id] = { ...all[id], ...o }; return { ...p, worlds: all } })
    return { world: nameOf(id), dress: store.project.worlds[id] ?? 'as on the map' }
  },
  async file_add({ url, name, kind }) {
    const s = await desk(), blob = await (await fetch(url)).blob()
    if (kind === 'lut' && !cube(await blob.text())) throw new Error('That is not a .cube colour table.')
    const id = await shelf.keep(blob)
    if (kind === 'sound') { const b = await s.player.sound(id); if (!b) throw new Error('This browser cannot read that sound. WAV, MP3, AAC, OGG and FLAC work.'); return { id, seconds: n(b.duration) } }
    if (kind === 'picture') { const im = await createImageBitmap(blob).catch(() => null); if (!im && !/svg/.test(blob.type)) throw new Error('This browser cannot read that picture. PNG, JPEG, WebP, AVIF, GIF and SVG work.'); return { id, width: im?.width, height: im?.height, use: `layer type image, fields { src: "${id}" }` } }
    if (kind === 'font') { const font = `own:${id}:${name.replace(/\.\w+$/, '')}`; await new FontFace(font, await blob.arrayBuffer()).load().catch(() => { throw new Error('That font file could not be read.') }); return { id, font, use: `as \`font\` in a layer: "${font}"` } }
    if (kind === 'lut') { commit((p) => ({ ...p, style: { ...p.style, lut: id } })); return { id, use: 'It is on. Its strength is the scene number `lut`.' } }
    return { id, use: `in a script: await lib.${/\.gl(b|tf)$/i.test(name) ? 'glb' : 'asset'}("${id}")` }
  },
  async sound({ id, src, name, start, end, from, gain, fade_in, fade_out, off }) {
    const s = await desk(); let x = store.project.sounds.find((y) => y.id === id)
    if (id !== undefined && !x) throw new Error(`There is no sound with the id "${id}" in the project.`)
    if (!x) { if (!src) throw new Error('Say which file: `file`, or the `src` that `file_add` gave.'); const b = await s.player.sound(src); if (!b) throw new Error('There is no sound with that `src`.'); const t = start ?? 0; x = { id: M.uid(), name: name ?? 'Sound', src, start: t, end: Math.min(Math.max(store.project.dur, t + 0.1), t + b.duration - (from ?? 0)), from: 0, gain: 1, fadeIn: 0, fadeOut: 0.5 } }
    const next = Object.fromEntries(Object.entries({ ...x, name: name ?? x.name, start: start ?? x.start, end: end ?? (start === undefined ? x.end : x.end + start - x.start), from: from ?? x.from, gain: gain === undefined ? x.gain : M.isKeyed(gain) ? keys(gain) : gain, fadeIn: fade_in ?? x.fadeIn, fadeOut: fade_out ?? x.fadeOut, off: off ?? x.off }).filter(([, v]) => v !== undefined))
    commit((p) => ({ ...p, sounds: p.sounds.some((y) => y.id === next.id) ? p.sounds.map((y) => (y.id === next.id ? next : y)) : [...p.sounds, next] })); return next
  },
  async pack() { await desk(); return b64(await shelf.pack(store.project)) },
  async open({ url, link, project }) {
    const s = await desk()
    if (project) { const p = M.read(project), bad = lost(project, p); store.open(p); s.player.seek(0); return { ...sum(), not_understood: bad.length ? bad.slice(0, 12) : undefined } }
    const p = link ? await shelf.fromLink(link.slice(link.indexOf('#'))) : await shelf.unpack(await (await fetch(url)).blob())
    store.open(p); s.player.seek(0); return sum()
  },
  async link() { await desk(); const own = shelf.assetsOf(store.project).length; return { hash: await shelf.toLink(store.project), left_out: own ? `${own} files of your own (sounds, pictures, fonts, LUT) do not fit in a link.` : undefined } },
  /** The project as it is, for the server to put back should the browser have to start again. */
  snapshot: () => (open() ? store.project : kept),

  // -- looking -----------------------------------------------------------------------------------------
  async still({ times, w, h, as = 'jpeg', what = 'all' }) {
    const s = await desk(), p = store.project, W = w ?? (h ? Math.round((h * p.w) / p.h) : p.w >= p.h ? 960 : Math.round((960 * p.w) / p.h)), H = h ?? Math.round((W * p.h) / p.w), pl = player(s), out = []
    for (const t of times) out.push(await still(pl, p, Math.min(p.dur, Math.max(0, t)), { as, w: W, h: H, what }))
    sound()
    return { w: W, h: H, pictures: await Promise.all(out.map(b64)) }
  },
  async sheet({ times, w = 480, what = 'all' }) {
    const s = await desk(), p = store.project, H = Math.round((w * p.h) / p.w), pl = player(s), cols = Math.min(times.length, w > 400 ? 3 : 4), c = Object.assign(document.createElement('canvas'), { width: cols * w, height: Math.ceil(times.length / cols) * H }), x = c.getContext('2d')
    for (const [i, t] of times.entries()) {
      const im = await createImageBitmap(await still(pl, p, Math.min(p.dur, Math.max(0, t)), { as: 'png', w, h: H, what })), X = (i % cols) * w, Y = Math.floor(i / cols) * H
      x.fillStyle = '#1a222a'; x.fillRect(X, Y, w, H); x.drawImage(im, X, Y); x.font = '600 15px sans-serif'; x.fillStyle = '#000a'; x.fillRect(X, Y, 62, 22); x.fillStyle = '#fff'; x.fillText(`${n(t, 2)} s`, X + 7, Y + 16)
    }
    sound()
    return { w: c.width, h: c.height, pictures: [await b64(await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)))] }
  },
  async frame({ t = 0, worlds: list, point }) {
    const s = await desk(), pl = player(s), p = store.project
    await pl.stocked(p); pl.seek(t); pl.now()
    const st = pl.stage, k = pl.take ?? st.look(p, t), pc = (v) => ({ across: n((v.x / st.W) * 100, 1), down: n((v.y / st.H) * 100, 1) })
    const seen = (q) => { const v = st.see(q.x, 0, q.z); return v && { ...brief(q), ...pc(v), radius: n(st.across(p, q.id, v.d), 1), distance: n(v.d, 2), in_frame: v.x >= 0 && v.y >= 0 && v.x <= st.W && v.y <= st.H } }
    const all = list ? list.map((q) => seen(world(q)) ?? { name: world(q).name, behind_the_camera: true }) : planets.map(seen).filter((v) => v?.in_frame).sort((a, b) => b.radius - a.radius || b.fame - a.fame).slice(0, 15)
    const hit = point && st.pick((point[0] / 100) * st.W, (point[1] / 100) * st.H, p), floor = point && st.ground((point[0] / 100) * st.W, (point[1] / 100) * st.H)
    return { t: n(k.t), frame: { width: n(st.W, 1), height: n(st.H, 1), note: 'Frame units: the short side is 1080. Across and down are percent, as layers take them.' }, camera: { eye: k.eye.map((v) => n(v)), at: k.at.map((v) => n(v)), ...angles({ ...k.pose, fov: k.fov, roll: k.roll }), beside: k.on === null ? null : nameOf(k.on), in_hyperspace: k.tunnel > 0 || k.streak > 0 }, worlds: all, layers: [...pl.boxes].map(([id, b]) => ({ id, ...pc(b), width: n(b.w, 0), height: n(b.h, 0) })), ...(point ? { under_the_point: hit === null ? null : brief(byId.get(hit)), on_the_galaxys_plane: floor && { x: n(floor.x), z: n(floor.z) } } : {}) }
  },

  // -- files ---------------------------------------------------------------------------------------------
  /** Settle the order for a film, or say why it cannot be made. */
  async order({ as = 'h264', w, h, fps, from, to, moments, shutter, what = 'all', rate, sound = true, worlds: many, about }) {
    await desk(); const p = store.project, [a, b] = span({ from, to }, p)
    if (!(as in FORMATS)) throw new Error(`There is no format "${as}". There are: ${Object.keys(FORMATS).join(', ')}.`)
    const even = (v) => Math.max(16, Math.round(v / 2) * 2), W = even(w ?? (h ? (h * p.w) / p.h : p.w)), H = even(h ?? (W * p.h) / p.w), F = fps ?? p.fps
    const o = { as, w: W, h: H, fps: F, from: a, to: b, moments: moments ?? 6, shutter: shutter ?? 0.5, what, rate: rate ?? goodRate(W, H, F, as), sound }
    if (['h264', 'hevc', 'webm'].includes(as) && !(await able(o))) throw new Error(`This browser cannot make ${FORMATS[as].label} at ${W}x${H}. ProRes, PNG and smaller sizes work.`)
    const mine = R.cast(p).filter((id) => byId.has(id))
    if (many?.length && !mine.length) throw new Error('A series needs a project that is about a world. This one names none.')
    return { order: o, replaced: many?.length && about === undefined && mine.length > 1 ? nameOf(mine[0]) : undefined, ext: FORMATS[as].ext, name: p.name, frames: Math.max(1, Math.round((b - a) * F)), about: many?.length ? (about === undefined ? mine[0] : mine.find((id) => id === world(about).id) ?? no(about, mine)) : null, worlds: many?.map((x) => { const y = world(x); return { id: y.id, name: y.name } }) }
  },
  async film({ order: o, url, dir, about, world: id, name }) {
    const s = await desk(), p = store.project, q = id === undefined || id === about ? p : R.swap(p, s.ground, about, id), pl = player(s)
    if (q !== p) pl.stage.forget()
    job = { stop: new AbortController(), news: null }
    try { await render(pl, q, o, dir ? await folder(room(url)) : await disk(handle(url)), name, (x) => { if (job) job.news = x }, job.stop.signal); sound(' The film is not complete.') } finally { job = null; if (q !== p) { pl.stage.forget(); pl.redraw() } }
    return true
  },
  news: () => job && (job.news ?? {}),
  stop: () => { job?.stop.abort(); return !!job },
  async track({ as, worlds: list, w, fps, from, to }) {
    const s = await desk(), p = store.project, pl = player(s), [a, b] = span({ from, to }, p), F = fps ?? p.fps, W = w ?? p.w, st = pl.stage
    pl.seek(a); pl.now()
    if (as === 'srt') return data.subtitles(p, a, b, nameOf)
    if (as === 'camera') { const t = data.camera(st, p, F, a, b); pl.redraw(); return t }
    const ids = list ? list.map((x) => world(x).id) : data.tracked(p, null)
    if (!ids.length) throw new Error('Say which `worlds` to follow: the project itself is about none.')
    const all = data.follow(st, p, ids, W, F, a, b); pl.redraw()
    if (as === 'csv') return data.table(all, F, a)
    if (all.length > 1) throw new Error('After Effects takes one world a file. Give one in `worlds`.')
    return data.afterEffects(all[0], W, Math.round((W * p.h) / p.w), F)
  },

  // -- beyond the interface -----------------------------------------------------------------------------
  async script({ name, code, t }) {
    const s = await desk(), f = await compile(code, 'THREE', 'lib'), made = await f(THREE, kit(s))
    if (!made || typeof made !== 'object' || !['camera', 'frame', 'draw'].some((k) => typeof made[k] === 'function')) throw new Error('The code has to return an object with at least one of the functions camera(k, p), frame({ root, k, t, p, stage }) or draw(ctx, sight, p).')
    extras.get(name)?.end?.(); extras.delete(name)
    extras.set(name, { cuts: made.cuts, camera: guard(name, made.camera), frame: guard(name, made.frame), draw: guard(name, made.draw), end: made.end })
    s.player.redraw()
    // One small frame at once: what is wrong with it only shows when it draws.
    await atlas.still({ times: [t ?? s.player.t], w: 160 })
    return { running: [...extras.keys()] }
  },
  async script_remove({ name }) {
    const s = await desk(), all = name === undefined ? [...extras.keys()] : [name]
    for (const k of all) { if (!extras.has(k)) throw new Error(`No script "${k}" is running.${extras.size ? ` There are: ${[...extras.keys()].join(', ')}.` : ''}`); extras.get(k).end?.(); extras.delete(k) }
    s.player.redraw(); return { running: [...extras.keys()] }
  },
  async js({ code, where = 'studio' }) {
    const s = where === 'studio' ? await studio() : (await map(), { ground: { radius: (id) => globalThis.galaxy.at.get(id)?.r } }), f = await compile(code, 'THREE', 'lib', 'atlas'), v = await f(THREE, kit(s), atlas)
    if (v instanceof Blob) return { type: v.type, bytes: v.size, base64: v.size < 8e6 ? await b64(v) : undefined }
    try { return v === undefined ? null : JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'function' ? '[function]' : x instanceof Map ? Object.fromEntries(x) : x instanceof Set ? [...x] : ArrayBuffer.isView(x) && x.length > 64 ? `[${x.constructor.name} of ${x.length}]` : x))) } catch { return String(v) }
  },
}
const lookOf = (k) => { const l = R.LOOKS.find((x) => x.k === k); if (!l) throw new Error(`There is no look "${k}". There are: ${R.LOOKS.map((x) => x.k).join(', ')}.`); return l }
const layerOf = (id) => { const l = store.project.layers.find((x) => x.id === id); if (!l) throw new Error(`There is no layer with the id "${id}". The project has: ${store.project.layers.map((x) => x.id).join(', ') || 'none'}.`); return l }

/** The one way in, for the server: what came out, or the sentence that went wrong. */
globalThis.atlas = async (f, args) => { try { return { ok: await atlas[f](args ?? {}) } } catch (e) { return { bad: e?.message ?? String(e), odd: !(e instanceof Error) || /^(TypeError|ReferenceError|RangeError)$/.test(e.name) ? e?.stack : undefined } } }
