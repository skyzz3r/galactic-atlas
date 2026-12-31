/** The settings of whatever is selected: a layer, a camera key, a sound; or of the picture as a whole. Rows come from the lists in model.ts. */
import { useRef } from 'react'
import type { Look as Recipe } from '../../types.ts'
import { shortName } from '../../regions.ts'
import { PLAIN } from '../../galaxy/planets.ts'
import { EASES, fieldsOf, isKeyed, LAYERS, MOVES, num, SAME, SCENE, STYLE, titleOf, val, type Ease, type Field, type Key, type Layer, type Num, type Prop, type Sound, type Spot, type Style, type Via, type WorldStyle } from '../model.ts'
import { keep } from '../shelf.ts'
import { store, useOf, useProject } from '../store.ts'
import { cube } from '../player.ts'
import { Bar, Choose, Colour, Diamond, Flag, FontPick, I, Icon, NumBox, PicturePick, RegionPick, RoutePick, Row, Slider, Tool, useDesk, useTime, WorldPick, WorldsPick, type KeyState } from './controls.tsx'
import { dropCam, retime } from './Timeline.tsx'

const stateOf = (a: unknown, t: number): KeyState => (!isKeyed(a) ? 'none' : (a as Key[]).some((k) => Math.abs(k.t - t) < SAME) ? 'here' : 'some')
const stepOf = (p: { min?: number; max?: number; step?: number }) => p.step ?? ((p.max! - p.min!) >= 100 ? 1 : (p.max! - p.min!) >= 12 ? 0.1 : 0.01)
const EASY = Object.entries(EASES)
/** Take the key at `t` out; the last one leaves its value behind as a plain number. */
const unkey = (a: Key<unknown>[], t: number) => { const left = a.filter((k) => Math.abs(k.t - t) >= SAME); return left.length ? left : a[0].v }

/** One number of the picture. */
function SceneRow({ p, a, t }: { p: Prop; a: Num | undefined; t: number }) {
  const v = num(a, t, p.d), step = stepOf(p), here = isKeyed(a) ? (a as Key[]).findIndex((k) => Math.abs(k.t - t) < SAME) : -1, set = (n: number) => store.scene(p.k, n, t)
  return (
    <>
      <Row label={p.label} tip={p.tip} onReset={() => store.edit((q) => { const { [p.k]: _, ...rest } = q.scene; return { ...q, scene: rest } })} keys={<Diamond name={p.label} state={stateOf(a, t)} onClick={() => (here >= 0 ? store.edit((q) => ({ ...q, scene: { ...q.scene, [p.k]: unkey(q.scene[p.k] as Key[], t) as Num } })) : store.scene(p.k, v, t, true))} />}>
        <Slider label={p.label} min={p.min} max={p.max} step={step} value={v} onChange={set} /><NumBox label={p.label} min={p.min} max={p.max} step={step} unit={p.unit} value={v} onChange={set} />
      </Row>
      {here >= 0 && <EaseRow value={(a as Key[])[here].e} onChange={(e) => store.edit((q) => ({ ...q, scene: { ...q.scene, [p.k]: (q.scene[p.k] as Key[]).map((k, i) => (i === here ? { ...k, e } : k)) } }))} />}
    </>
  )
}
const EaseRow = ({ value, onChange }: { value?: Ease; onChange: (e: Ease) => void }) => <Row label="To the next key"><Choose label="How it moves to the next key" of={EASY} value={value ?? 'soft'} onChange={(v) => onChange(v as Ease)} /></Row>
const Group = ({ name, children }: { name: string; children: React.ReactNode }) => <section className="group"><h3>{name}</h3>{children}</section>

function Scenes({ groups, t }: { groups: string[]; t: number }) {
  const p = useProject()
  return <>{groups.map((g) => <Group key={g} name={g}>{(SCENE as readonly Prop[]).filter((s) => s.g === g).map((s) => <SceneRow key={s.k} p={s} a={p.scene[s.k]} t={t} />)}</Group>)}</>
}

// -- a layer ----------------------------------------------------------------------------------

function FieldRow({ l, f, t }: { l: Layer; f: Field; t: number }) {
  const { player } = useDesk(), at = Math.max(0, t - l.start), raw = l.p[f.k], v = val(l, f.k, t) as unknown, set = (x: unknown) => store.field(l.id, f.k, x, player.t), reset = () => store.layer(l.id, (x) => { const { [f.k]: _, ...rest } = x.p; return { ...x, p: rest } })
  const here = isKeyed(raw) ? (raw as Key[]).findIndex((k) => Math.abs(k.t - at) < SAME) : -1
  const keys = f.anim ? <Diamond name={f.label} state={stateOf(raw, at)} onClick={() => (here >= 0 ? store.layer(l.id, (x) => ({ ...x, p: { ...x.p, [f.k]: unkey(x.p[f.k] as Key<unknown>[], at) } })) : store.field(l.id, f.k, v, player.t, true))} /> : undefined
  const easy = here >= 0 && <EaseRow value={(raw as Key[])[here].e} onChange={(e) => store.layer(l.id, (x) => ({ ...x, p: { ...x.p, [f.k]: (x.p[f.k] as Key[]).map((k, i) => (i === here ? { ...k, e } : k)) } }))} />
  let body: React.ReactNode
  if (f.kind === 'num') body = <><Slider label={f.label} min={f.min!} max={f.max!} step={stepOf(f)} value={v as number} onChange={set} /><NumBox label={f.label} min={f.min!} max={f.max!} step={stepOf(f)} unit={f.unit} value={v as number} onChange={set} /></>
  else if (f.kind === 'color') body = <Colour label={f.label} value={v as string} onChange={set} />
  else if (f.kind === 'flag') body = <Flag label={f.label} value={v as boolean} onChange={set} />
  else if (f.kind === 'pick') body = <Choose label={f.label} of={f.of!} value={String(v)} onChange={set} />
  else if (f.kind === 'text') body = <input className="type" aria-label={f.label} value={v as string} onChange={(e) => set(e.target.value)} onBlur={() => store.rest()} />
  else if (f.kind === 'long') return <Row label={f.label} block><textarea aria-label={f.label} rows={Math.min(8, Math.max(2, String(v).split('\n').length + 1))} value={v as string} onChange={(e) => set(e.target.value)} onBlur={() => store.rest()} /></Row>
  else if (f.kind === 'font') body = <FontPick value={v as string} onChange={set} />
  else if (f.kind === 'world') body = <WorldPick clear label={f.label} hold={v && !('id' in (v as Spot)) ? 'The middle of the galaxy' : undefined} value={v && 'id' in (v as Spot) ? (v as { id: number }).id : null} onPick={(id) => set(id === null ? null : { id })} />
  else if (f.kind === 'worlds') return <Row label={f.label} block><WorldsPick label={f.label} value={v as number[]} onChange={set} /></Row>
  else if (f.kind === 'route') body = <RoutePick label={f.label} value={v as number} onChange={set} />
  else if (f.kind === 'region') body = <RegionPick label={f.label} value={v as string} onChange={set} />
  else if (f.kind === 'image') body = <PicturePick value={v as string | null} onChange={set} />
  else body = <div className="ticks">{f.of!.map(([k, name]) => { const on = (v as string[]).includes(k); return <button key={k} type="button" aria-pressed={on} onClick={() => set(on ? (v as string[]).filter((x) => x !== k) : [...(v as string[]), k])}>{name}</button> })}</div>
  return <><Row label={f.label} keys={keys} onReset={reset} block={f.kind === 'many'}>{body}</Row>{easy}</>
}

/** Drawn in the scene itself: only some ways in and out make sense there. */
const SOLID: Record<string, string[]> = { path: ['none', 'fade', 'draw'], region: ['none', 'fade', 'draw'], event: ['none'], labels: ['none', 'fade'], marks: ['none', 'fade'], crawl: ['none', 'fade'], image: ['none', 'fade', 'rise', 'drop', 'left', 'right', 'scale', 'wipe', 'blur', 'flicker'], logo: ['none', 'fade', 'rise', 'drop', 'left', 'right', 'scale', 'wipe', 'blur', 'flicker'] }
function LayerPanel({ l, t }: { l: Layer; t: number }) {
  const { byId } = useDesk(), fields = fieldsOf(l.type), shown = fields.filter((f) => { if (!f.when) return true; const [k, ...ok] = f.when; return ok.includes(val(l, k, t) as unknown) }), groups = [...new Set(shown.map((f) => f.g ?? ''))]
  const moves = Object.entries(MOVES).filter(([k]) => !SOLID[l.type] || SOLID[l.type].includes(k)), title = titleOf(l, (id) => byId.get(id)?.name)
  const set = (side: 'in' | 'out') => (v: Partial<Layer['in']>) => store.layer(l.id, (x) => ({ ...x, [side]: { ...x[side], ...v } }), `${l.id}.${side}`)
  return (
    <>
      <header className="who"><small>{LAYERS[l.type].label}</small><input aria-label="Name of this layer" value={l.name} placeholder={title} onChange={(e) => store.layer(l.id, (x) => ({ ...x, name: e.target.value }), `${l.id}.name`)} onBlur={() => store.rest()} /></header>
      {groups.map((g) => { const list = shown.filter((f) => (f.g ?? '') === g).map((f) => <FieldRow key={f.k} l={l} f={f} t={t} />); return g ? <Group key={g} name={g}>{list}</Group> : <section className="group" key="_">{list}</section> })}
      <Group name="Time">
        <Row label="Starts"><NumBox label="Starts" min={-60} max={3600} step={0.01} unit="s" value={l.start} onChange={(v) => store.layer(l.id, (x) => ({ ...x, start: v, end: Math.max(x.end, v + 0.1) }), `${l.id}.start`)} /></Row>
        <Row label="Ends"><NumBox label="Ends" min={0} max={3600} step={0.01} unit="s" value={l.end} onChange={(v) => store.layer(l.id, (x) => ({ ...x, end: Math.max(v, x.start + 0.1) }), `${l.id}.end`)} /></Row>
        {moves.length > 1 && (['in', 'out'] as const).map((s) => <Row key={s} label={s === 'in' ? 'Comes in' : 'Goes out'}><Choose label={s === 'in' ? 'How it comes in' : 'How it goes out'} of={moves} value={l[s].k} onChange={(k) => set(s)({ k: k as Layer['in']['k'] })} />{l[s].k !== 'none' && <NumBox label={`${s === 'in' ? 'In' : 'Out'} lasts`} min={0.05} max={20} step={0.05} unit="s" value={l[s].d} onChange={(d) => set(s)({ d })} />}</Row>)}
      </Group>
      <div className="acts"><button type="button" className="btn" onClick={copyLayer}><Icon d={I.copy} size={14} />Duplicate</button><button type="button" className="btn" onClick={() => { store.edit((q) => ({ ...q, layers: q.layers.filter((x) => x.id !== l.id) })); store.select(null) }}><Icon d={I.bin} size={14} />Delete</button></div>
    </>
  )
}
/** A second one of the selected layer, over it. */
export function copyLayer() {
  const s = store.sel
  if (s?.kind !== 'layer') return
  const id = Math.random().toString(36).slice(2, 10)
  store.edit((q) => { const i = q.layers.findIndex((x) => x.id === s.id), l = q.layers[i]; return { ...q, layers: [...q.layers.slice(0, i + 1), { ...l, id, p: { ...l.p, ...(typeof l.p.x === 'number' ? { x: l.p.x + 2, y: (typeof l.p.y === 'number' ? l.p.y : 50) + 3 } : {}) } }, ...q.layers.slice(i + 1)] } })
  store.select({ kind: 'layer', id })
}

// -- the camera -----------------------------------------------------------------------------------

const DEG = 180 / Math.PI
const WAYS: [string, string][] = [['move', 'Move there'], ['cut', 'Cut'], ['jump', 'Hyperspace jump'], ['lanes', 'Along the lanes between the worlds'], ['route', 'Along a trade route'], ['dip', 'Cut in a fade'], ['flash', 'Cut in a flash'], ['whip', 'Cut in a whip pan']]
function CamPanel({ i }: { i: number }) {
  const { player, byId } = useDesk(), p = useProject(), k = p.cam[i], via: Via = k.via ?? { k: 'move' }
  const edit = (f: (x: typeof k) => typeof k, tag: string) => store.edit((q) => ({ ...q, cam: q.cam.map((x, j) => (j === i ? f(x) : x)) }), `cam.${i}.${tag}`), pose = (n: keyof typeof k.pose, v: number) => edit((x) => ({ ...x, pose: { ...x.pose, [n]: v } }), n)
  const way = (v: string): Via => (v === 'route' ? { k: 'route', n: 1, chase: 1 } : v === 'lanes' ? { k: 'lanes', chase: 1 } : v === 'dip' ? { k: 'dip', d: 1 } : v === 'flash' || v === 'whip' ? { k: v, d: 0.5 } : ({ k: v } as Via))
  const n = (label: string, key: keyof typeof k.pose, min: number, max: number, step: number, unit = '', by = 1) => <Row label={label}><Slider label={label} min={min} max={max} step={step} value={k.pose[key] * by} onChange={(v) => pose(key, v / by)} /><NumBox label={label} min={min} max={max} step={step} unit={unit} value={k.pose[key] * by} onChange={(v) => pose(key, v / by)} /></Row>
  return (
    <>
      <header className="who"><small>Camera key {i + 1} of {p.cam.length}</small><b>{k.on != null ? byId.get(k.on)?.name : 'On the map'}</b></header>
      <section className="group">
        <Row label="At"><NumBox label="Time of this key" min={0} max={3600} step={0.01} unit="s" value={k.t} onChange={(v) => store.edit((q) => ({ ...q, cam: retime(q.cam, i, v) }), `cam.${i}.t`)} /></Row>
        {i > 0 && <Row label="Gets here by"><Choose label="How the camera gets here" of={WAYS} value={via.k} onChange={(v) => edit((x) => ({ ...x, via: way(v) }), 'via')} /></Row>}
        {i > 0 && via.k === 'route' && <Row label="Route"><RoutePick label="Route to ride along" value={via.n} onChange={(v) => edit((x) => ({ ...x, via: { ...via, n: v } }), 'route')} /></Row>}
        {i > 0 && 'chase' in via && <Row label="Look down the lane"><Slider label="Look down the lane" min={0} max={1} step={0.01} value={via.chase} onChange={(v) => edit((x) => ({ ...x, via: { ...via, chase: v } }), 'chase')} /></Row>}
        {i > 0 && 'd' in via && <Row label="Takes"><NumBox label="Length of the transition" min={0.1} max={6} step={0.05} unit="s" value={via.d} onChange={(d) => edit((x) => ({ ...x, via: { ...via, d } }), 'd')} /></Row>}
        {i < p.cam.length - 1 && <EaseRow value={k.e} onChange={(e) => edit((x) => ({ ...x, e }), 'e')} />}
        {via.k === 'lanes' && (k.on == null || p.cam[i - 1]?.on == null) && <p className="note">Both this key and the one before have to be beside a world.</p>}
      </section>
      <Group name="View">
        <Row label="Beside"><WorldPick clear label="The world this key is beside" hold="No world" value={k.on ?? null} onPick={(id) => { const w = id === null ? null : player.stage.parts.at.get(id); edit((x) => ({ ...x, on: id, pose: w ? { ...x.pose, x: w.x, z: w.z } : x.pose }), 'on') }} /></Row>
        {n('Distance', 'd', 0.5, 600, 0.1)}{n('Bearing', 'az', -720, 720, 0.5, '°', DEG)}{n('Height', 'pol', 0, 180, 0.5, '°', DEG)}{n('Roll', 'roll', -90, 90, 0.5, '°')}{n('Field of view', 'fov', 8, 100, 0.5, '°')}
        {n('Looks at, across', 'x', -160, 160, 0.05)}{n('Looks at, up', 'y', -60, 60, 0.05)}{n('Looks at, down', 'z', -160, 160, 0.05)}
      </Group>
      <div className="acts"><button type="button" className="btn" onClick={() => { const v = player.take?.pose; if (v) edit((x) => ({ ...x, pose: { ...v }, on: player.take!.on }), 'grab') }}><Icon d={I.camera} size={14} />Take this view</button><button type="button" className="btn" disabled={p.cam.length < 2} onClick={() => dropCam(i)}><Icon d={I.bin} size={14} />Delete</button></div>
    </>
  )
}

function SoundPanel({ s }: { s: Sound }) {
  const set = (v: Partial<Sound>, tag: string) => store.sound(s.id, (x) => ({ ...x, ...v }), `${s.id}.${tag}`), g = num(s.gain, 0, 1)
  return (
    <>
      <header className="who"><small>Sound</small><input aria-label="Name" value={s.name} onChange={(e) => set({ name: e.target.value }, 'name')} /></header>
      <section className="group">
        <Row label="Volume"><Slider label="Volume" min={0} max={2} step={0.01} value={g} onChange={(v) => set({ gain: v }, 'gain')} /><NumBox label="Volume" min={0} max={2} step={0.01} value={g} onChange={(v) => set({ gain: v }, 'gain')} /></Row>
        <Row label="Fades in"><NumBox label="Fades in" min={0} max={30} step={0.05} unit="s" value={s.fadeIn} onChange={(v) => set({ fadeIn: v }, 'in')} /></Row>
        <Row label="Fades out"><NumBox label="Fades out" min={0} max={30} step={0.05} unit="s" value={s.fadeOut} onChange={(v) => set({ fadeOut: v }, 'out')} /></Row>
        <Row label="Starts at"><NumBox label="Starts at" min={0} max={3600} step={0.01} unit="s" value={s.start} onChange={(v) => set({ start: v, end: v + s.end - s.start }, 'start')} /></Row>
        <Row label="Skips the first"><NumBox label="Skips the first" min={0} max={3600} step={0.01} unit="s" value={s.from} onChange={(v) => set({ from: v }, 'from')} /></Row>
      </section>
      <div className="acts"><button type="button" className="btn" onClick={() => { store.edit((q) => ({ ...q, sounds: q.sounds.filter((x) => x.id !== s.id) })); store.select(null) }}><Icon d={I.bin} size={14} />Delete</button></div>
    </>
  )
}

// -- the whole picture --------------------------------------------------------------------------------

const style = (v: Partial<Style>, tag = '') => store.edit((q) => ({ ...q, style: { ...q.style, ...v } }), tag && `style.${tag}`)
function StylePanel() {
  const { byId, say } = useDesk(), { style: s } = useProject(), lut = useRef<HTMLInputElement>(null)
  return (
    <>
      <Group name="Background">
        <Bar label="Behind the map" value={s.back} of={[['space', 'Space'], ['clear', 'See-through'], ['color', 'Colour']]} onChange={(v) => style({ back: v as Style['back'] })} />
        {s.back === 'color' && <Row label="Colour"><Colour label="Background" value={s.backColor} onChange={(v) => style({ backColor: v! }, 'back')} /></Row>}
        {s.back === 'clear' && <p className="note">Export as ProRes 4444, PNG pictures or WebM to keep it see-through.</p>}
        <Row label="Sky of"><RegionPick label="Sky of a region" none="Wherever the camera is" value={s.mood} onChange={(v) => style({ mood: v })} /></Row>
      </Group>
      <Group name="Spotlight">
        <p className="note">What is chosen here stays lit. The rest follows “Worlds outside the spotlight” under Map.</p>
        <Row label="Regions" block><div className="many">{s.spot.regions.map((r) => <span key={r} className="bit">{shortName(r)}<button type="button" aria-label={`Remove ${shortName(r)}`} onClick={() => style({ spot: { ...s.spot, regions: s.spot.regions.filter((x) => x !== r) } })}><Icon d={I.close} size={10} /></button></span>)}<RegionPick label="Add a region" none="Add a region" value={null} onChange={(r) => { if (r && !s.spot.regions.includes(r)) style({ spot: { ...s.spot, regions: [...s.spot.regions, r] } }) }} /></div></Row>
        <Row label="Worlds" block><WorldsPick label="Add a world" value={s.spot.ids.filter((id) => byId.has(id))} onChange={(ids) => style({ spot: { ...s.spot, ids } })} /></Row>
      </Group>
      <Group name="Colours of the map">
        <Row label="Lanes"><Colour label="Lanes" none="As the map" value={s.laneColor} onChange={(v) => style({ laneColor: v }, 'lane')} /></Row>
        <Row label="Borders"><Colour label="Borders" none="As the map" value={s.borderColor} onChange={(v) => style({ borderColor: v }, 'border')} /></Row>
        <Row label="Grid"><Colour label="Grid" none="As the map" value={s.gridColor} onChange={(v) => style({ gridColor: v }, 'grid')} /></Row>
        <Row label="Shadows, split toning"><Colour label="Shadows" value={s.shadow} onChange={(v) => style({ shadow: v! }, 'shadow')} /></Row>
        <Row label="Highlights, split toning"><Colour label="Highlights" value={s.light} onChange={(v) => style({ light: v! }, 'light')} /></Row>
        <Row label="Hologram"><Colour label="Hologram" value={s.holo} onChange={(v) => style({ holo: v! }, 'holo')} /></Row>
        <Row label="Fades to"><Colour label="Colour it fades to" value={s.cover} onChange={(v) => style({ cover: v! }, 'cover')} /></Row>
        <Row label="LUT"><button type="button" className="btn" onClick={() => lut.current?.click()}>{s.lut ? 'Replace' : 'Load a .cube file'}</button>{s.lut && <Tool d={I.close} name="Remove the LUT" onClick={() => style({ lut: null })} />}<input ref={lut} type="file" accept=".cube" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { cube(await f.text()); style({ lut: await keep(f) }) } catch (x) { say((x as Error).message, true) } }} /></Row>
      </Group>
      <Group name="Movement">
        {([['rate', 'Speed of time', 0, 20, 'How fast worlds turn, moons circle and ships fly'], ['epoch', 'Starting moment', 0, 600, 'Shows other sides of worlds and other places of ships'], ['flow', 'Lights on the lanes', 0, 5, ''], ['drift', 'Slow turn', -30, 30, 'Degrees a second, on top of the camera keys'], ['shakeRate', 'Speed of the shake', 0.1, 5, '']] as const).map(([k, l, lo, hi, tip]) => <Row key={k} label={l} tip={tip || undefined} onReset={() => style({ [k]: STYLE[k] })}><Slider label={l} min={lo} max={hi} step={hi > 100 ? 1 : 0.05} value={s[k]} onChange={(v) => style({ [k]: v }, k)} /><NumBox label={l} min={lo} max={hi} step={hi > 100 ? 1 : 0.05} value={s[k]} onChange={(v) => style({ [k]: v }, k)} /></Row>)}
        <Row label="Other worlds shrink up close"><Flag label="Other worlds shrink up close" value={s.shrink} onChange={(v) => style({ shrink: v })} /></Row>
        <Row label="Lines fade up close"><Flag label="Lines fade up close" value={s.recede} onChange={(v) => style({ recede: v })} /></Row>
      </Group>
    </>
  )
}

const SURFACE = ['Sea', 'Ice', 'Cloud', 'City lights', 'Lava', 'Craters', 'Rings', 'Mountains']
/** Another look for one world, in this project only. */
function WorldPanel() {
  const { byId } = useDesk(), p = useProject(), id = useOf(() => store.subject), w = id === null ? undefined : byId.get(id), plain = !w?.kind || w.kind === 'world', base: Recipe = w?.look ?? PLAIN, own: WorldStyle = (id !== null && p.worlds[id]) || {}
  const set = (v: Partial<WorldStyle>, tag: string) => store.edit((q) => ({ ...q, worlds: { ...q.worlds, [id!]: { ...q.worlds[id!], ...v } } }), `world.${id}.${tag}`), c = own.c ?? base.c, surf = own.p ?? base.p, type = own.t ?? (base.t as 0 | 1 | 2)
  return (
    <>
      <section className="group"><Row label="World" block><WorldPick label="World to change" value={id} onPick={(x) => store.about(x)} /></Row></section>
      {!w ? <p className="note">Pick a world, here or in the picture, to change how it looks in this project. The map itself stays as it is.</p> : !plain ? <p className="note">Only worlds can be repainted. {w.name} is not one.</p> : (
        <>
          <Group name="Surface">
            <Bar label="Kind of world" value={String(type)} of={[['0', 'Solid'], ['1', 'Gas giant'], ['2', 'City']]} onChange={(v) => set({ t: +v as 0 | 1 | 2 }, 't')} />
            {(['Low ground', 'Middle ground', 'High ground', 'Sea'] as const).map((l, i) => <Row key={l} label={type === 1 ? ['Dark bands', 'Bands', 'Light bands', 'Storms'][i] : l}><Colour label={l} value={c[i]} onChange={(v) => set({ c: c.map((x, j) => (j === i ? v! : x)) as WorldStyle['c'] }, `c${i}`)} /></Row>)}
            {SURFACE.map((l, i) => <Row key={l} label={l}><Slider label={l} min={0} max={1} step={0.01} value={surf[i]} onChange={(v) => set({ p: surf.map((x, j) => (j === i ? v : x)) }, `p${i}`)} /><NumBox label={l} min={0} max={1} step={0.01} value={surf[i]} onChange={(v) => set({ p: surf.map((x, j) => (j === i ? v : x)) }, `p${i}`)} /></Row>)}
          </Group>
          <Group name="Air and size">
            <Row label="Air"><Colour label="Air" none="None" value={(own.a ?? base.a) || null} onChange={(v) => set({ a: v ?? '', density: v ? own.density : 0 }, 'a')} /></Row>
            <Row label="Thickness of the air"><Slider label="Thickness of the air" min={0} max={1.5} step={0.01} value={own.density ?? (base.a ? 0.7 : 0)} onChange={(v) => set({ density: v }, 'density')} /></Row>
            <Row label="Size"><Slider label="Size" min={0.2} max={4} step={0.01} value={own.size ?? 1} onChange={(v) => set({ size: v }, 'size')} /><NumBox label="Size" min={0.2} max={4} step={0.01} value={own.size ?? 1} onChange={(v) => set({ size: v }, 'size')} /></Row>
            <Row label="Hidden"><Flag label="Hidden" value={!!own.hide} onChange={(v) => set({ hide: v }, 'hide')} /></Row>
          </Group>
          <div className="acts"><button type="button" className="btn" disabled={!p.worlds[id!]} onClick={() => store.edit((q) => { const { [id!]: _, ...rest } = q.worlds; return { ...q, worlds: rest } })}>As on the map</button></div>
        </>
      )}
    </>
  )
}

const TABS = [['camera', 'Frame'], ['map', 'Map'], ['light', 'Light'], ['lens', 'Lens'], ['style', 'Style'], ['worlds', 'Worlds']] as const
/** `frame`: the shape and rate of the picture, where the bar at the top has no room for them. */
export default function Inspector({ frame }: { frame?: React.ReactNode }) {
  const t = useTime(), p = useProject(), sel = useOf(() => store.sel), tab = useOf(() => store.tab)
  const l = sel?.kind === 'layer' ? p.layers.find((x) => x.id === sel.id) : undefined, s = sel?.kind === 'sound' ? p.sounds.find((x) => x.id === sel.id) : undefined, cam = sel?.kind === 'cam' && p.cam[sel.i]
  return (
    <aside className="panel inspector" aria-label="Settings">
      <nav className="tabs" role="tablist">{TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={!sel && tab === k} onClick={() => store.show(k)}>{label}</button>)}</nav>
      <div className="scroll">
        {l ? <LayerPanel key={l.id} l={l} t={t} /> : cam && sel?.kind === 'cam' ? <CamPanel i={sel.i} /> : s ? <SoundPanel s={s} />
          : tab === 'camera' ? <>{frame && <section className="group">{frame}</section>}<Scenes groups={['Frame']} t={t} /><p className="note">{frame ? 'Drag the picture to turn the camera. Tap a key on the camera’s line to set how near it is, its height and its lens.' : 'Drag the picture to turn the camera, right-drag to move it, scroll to zoom. Select a key on the camera’s line to set it exactly.'}</p></>
          : tab === 'map' ? <Scenes groups={['Map', 'Space', 'Beside a world']} t={t} /> : tab === 'light' ? <Scenes groups={['Light']} t={t} /> : tab === 'lens' ? <Scenes groups={['Lens', 'Hologram']} t={t} /> : tab === 'style' ? <StylePanel /> : <WorldPanel />}
      </div>
    </aside>
  )
}

