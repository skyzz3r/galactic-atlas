import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Lanes, Planet } from '../types.ts'
import type { Subject } from '../App.tsx'
import { colorOf, shortName } from '../regions.ts'
import { WRECKED } from '../data/network.ts'
import { cached, intro, type Intro } from '../data/wookiee.ts'
import { Frame } from './frame.tsx'
import { Aure, Blocks, Decode, Dial, Orrery, Triangles } from './parts.tsx'

type Props = {
  subject: Subject
  open: boolean
  world: Planet | null
  planets: Planet[]
  /** The dataset as shipped: lane stops index into it, whatever has since been edited. */
  base: Planet[]
  lanes: Lanes
  onWorld: (p: Planet) => void
  onRoute: (n: number) => void
  onRegion: (name: string) => void
}

const forms: Intl.NumberFormat[] = []
/** Making a format takes far longer than using it, so each is made once. */
export const figure = (v: number, dp = 0) => (forms[dp] ??= new Intl.NumberFormat(undefined, { maximumFractionDigits: dp })).format(v)
const num = (v: number | null | undefined, unit = '', dp = 0) => (v == null ? null : `${figure(v, dp)}${unit}`)
const KIND: Record<string, string> = { nebula: 'Nebula', cluster: 'Star cluster', belt: 'Asteroid field', station: 'Space station', ringworld: 'Ringworld' }
const BIOME: Record<string, string> = { city: 'City world', gas: 'Gas giant', volcanic: 'Volcanic world', ice: 'Ice world', ocean: 'Ocean world', desert: 'Desert world', barren: 'Barren world', jungle: 'Jungle world', forest: 'Forest world', swamp: 'Swamp world', temperate: 'Temperate world', savanna: 'Grassland world', mountain: 'Mountain world', badlands: 'Badlands world', tundra: 'Tundra world', toxic: 'Toxic world', crystal: 'Crystalline world' }
export const typeOf = (p: Planet) => KIND[p.kind ?? ''] ?? BIOME[p.look?.biome ?? ''] ?? 'World'

/** The first few sentences: enough to say what a world is without burying its facts. */
const opening = (t: string) => { let o = ''; for (const s of t.split(/(?<=[.!?])\s+(?=[A-Z])/)) { if (o && o.length + s.length > 340) break; o += (o ? ' ' : '') + s } return o }

/** Long lists are cut at a comma; the whole of it stays on hover. */
const brief = (s: string) => { if (s.length <= 84) return s; const i = s.lastIndexOf(',', 80); return `${s.slice(0, i > 30 ? i : 80)}…` }

/** A title set to fill its column, whatever the length of the name, with the same name in the galaxy's own script. */
function Title({ children }: { children: string }) {
  const words = children.split(' '), long = Math.max(...words.map((w) => w.length), children.length / 2.6)
  return <><h1 style={{ '--n': long } as CSSProperties}><Decode text={children} delay={330} step={46} /></h1><Aure className="script">{children}</Aure></>
}
const Dot = ({ region }: { region: string }) => <i className="dot" style={{ background: colorOf(region) }} />

function useIntro(title: string | undefined) {
  const [doc, setDoc] = useState<Intro | null>(null)
  useEffect(() => {
    if (!title) return
    setDoc(null)
    let live = true
    intro(title).then((d) => live && setDoc(d)).catch(() => live && setDoc({ text: '', url: '', title }))
    return () => { live = false }
  }, [title])
  return doc?.title === undefined ? null : doc
}

/** The gauges a world has readings for: where it lies, what it keeps company with, then its measurements. */
function gauges(p: Planet) {
  const out: ReactNode[] = [], used = new Set<string>()
  if (p.distance != null) { out.push(<Dial key="core" part={p.distance / 60000} value={num(p.distance)!} unit="light years" label="From the Core" />); used.add('core') }
  if (p.suns || p.moons) { out.push(<Orrery key="orrery" suns={p.suns ?? 0} moons={p.moons ?? 0} />); used.add('orrery') }
  const rest: [string, number | null, number, string, string][] = [['size', p.diameter, 25000, 'km', 'Diameter'], ['day', p.day, 48, 'hours', 'Day'], ['gravity', p.gravity, 2, 'standard', 'Gravity']]
  for (const [k, v, max, unit, label] of rest) if (v != null && out.length < 3) { out.push(<Dial key={k} part={v / max} value={num(v, '', 2)!} unit={unit} label={label} order={out.length} />); used.add(k) }
  return { out, used }
}

type Card = { key: string; tag: string; seed: number; left: ReactNode; right: ReactNode }

/** A new card, `ms` after the screens open. Building everything in the frame you arrive on was a visible stop. */
function useLate(card: Card | null, open: boolean, ms: number) {
  const [ready, setReady] = useState<string>(), held = useRef(card), key = open ? card?.key : undefined
  useEffect(() => { if (!key) return; const t = setTimeout(() => setReady(key), ms); return () => clearTimeout(t) }, [key, ms])
  if (ready === card?.key) held.current = card
  return held.current
}

/**
 * What there is to say, either side of the subject: a databank tile on the left, the
 * instruments and where to go on the right. Worlds, routes and regions share both.
 */
export default memo(function Wings({ subject, open, world, planets, base, lanes, onWorld, onRoute, onRegion }: Props) {
  const doc = useIntro(world ? world.page ?? world.name : undefined)
  const at = world ? base.findIndex((p) => p.id === world.id) : -1
  const calls = useMemo(() => lanes.routes.filter((r) => at >= 0 && r.stops.includes(at)), [lanes, at])
  // Keep the last contents while the wings close, so they leave with something on them.
  const kept = useRef<Card | null>(null)

  if (subject?.kind === 'world' && world) {
    const { out, used } = gauges(world), skip = (k: string, v: string | null | undefined) => (used.has(k) ? null : v)
    const facts: [string, string | null | undefined][] = [
      ['Sector', world.sector], ['Star', world.sun], ['Climate', world.climate], ['Terrain', world.terrain], ['Species', world.species], ['Population', world.population],
      ['Diameter', skip('size', num(world.diameter, ' km'))], ['Day', skip('day', num(world.day, ' hours', 1))], ['Year', num(world.year, ' days', 1)], ['Gravity', skip('gravity', num(world.gravity, ' standard', 2))],
      ['Index lists', world.gridAtlas ? `${world.gridAtlas}, but its dot is in ${world.grid}` : null], ['Notes', world.note],
    ]
    kept.current = {
      key: `w${world.id}`, tag: world.grid, seed: world.id,
      left: (
        <>
          <Title>{world.name}</Title>
          <p className="kind">{typeOf(world)} in {/^(Core|Colonies|Inner|Expansion|Mid|Outer|Deep|Unknown|Corporate)/.test(world.region) ? 'the ' : ''}<button className="link" onClick={() => onRegion(world.region)}>{shortName(world.region)}</button></p>
          <div className="prose">
            {!doc && !cached(world.page ?? world.name) && <div className="reading" aria-label="Loading the article"><i /><i /><i /><i /></div>}
            {doc?.text && <p>{opening(doc.text)}</p>}
            {doc && !doc.text && <p className="quiet">Nothing is written about this one on Wookieepedia, or it could not be reached.</p>}
            {WRECKED.has(world.name) && <p className="quiet">This world was destroyed. You are looking at its debris; the record is from before.</p>}
            {world.look?.src === 'inferred' && <p className="quiet">No surface is recorded, so its appearance is an artist's impression.</p>}
          </div>
          {doc?.text && <a className="more" href={doc.url} target="_blank" rel="noreferrer"><i><svg viewBox="0 0 18 18" aria-hidden><path d="M6 12 12 6M7 6h5v5" /></svg></i>Read more on Wookieepedia</a>}
        </>
      ),
      right: (
        <>
          <div className="dials">{out}</div>
          <dl>{facts.map(([k, v]) => (v ? <div key={k}><dt>{k}</dt><dd title={v}>{k === 'Notes' ? v : brief(v)}</dd></div> : null))}</dl>
          {calls.length > 0 && <div className="calls"><h2>Trade routes calling here</h2>{calls.map((r) => <button key={r.n} onClick={() => onRoute(r.n)}><Frame shape="arrow" /><i className="num">{r.n}</i><span>{r.name}</span></button>)}</div>}
        </>
      ),
    }
  } else if (subject?.kind === 'route') {
    // The trace doubles back in places to reach a badge; a world is still one stop.
    const r = lanes.routes.find((x) => x.n === subject.n)!, stops = [...new Set(r.stops)].flatMap((i) => planets.find((p) => p.id === base[i].id) ?? [])
    const first = stops[0]?.name, last = stops.at(-1)?.name
    kept.current = {
      key: `r${r.n}`, tag: `Route ${r.n}`, seed: r.n + 40,
      left: (
        <>
          <Title>{r.name}</Title>
          <p className="kind">{r.main ? 'Main trade route' : 'Trade route'}</p>
          <div className="prose"><p>{stops.length > 1 ? `Runs from ${first} to ${last}, calling at ${stops.length} worlds.` : `Runs from ${first} into the Corporate Sector.`}</p></div>
        </>
      ),
      right: <><h2>{stops.length > 1 ? 'Every stop, in order' : 'Its only stop'}</h2><ol className="line-of-stops">{stops.map((p, i) => <li key={`${p.id}-${i}`} style={{ '--i': Math.min(i, 16) } as CSSProperties}><button onClick={() => onWorld(p)}><i style={{ background: colorOf(p.region) }} /><span>{p.name}</span><b>{p.grid}</b></button></li>)}</ol></>,
    }
  } else if (subject?.kind === 'region') {
    const inside = planets.filter((p) => p.region === subject.name), top = [...inside].sort((a, b) => b.n - a.n).slice(0, 14)
    kept.current = {
      key: `g${subject.name}`, tag: `${figure(inside.length)} places`, seed: subject.name.length * 3,
      left: (
        <>
          <Title>{shortName(subject.name)}</Title>
          <p className="kind"><Dot region={subject.name} />{figure(inside.length)} of the {figure(planets.length)} places on this map</p>
          <div className="prose"><p>{/Unknown|Wild/.test(subject.name) ? 'Everything here lies outside the last border the source map prints.' : 'Everything here lies inside the border the source map prints.'} Click any world to go there.</p></div>
        </>
      ),
      right: <><h2>Best known here</h2><ol className="worlds">{top.map((p, i) => <li key={p.id} style={{ '--i': i } as CSSProperties}><button onClick={() => onWorld(p)}><span>{p.name}</span><b>{p.grid}</b></button></li>)}</ol></>,
    }
  }
  const now = kept.current, k = useLate(now, open, 45), s = useLate(now, open, 120)
  return (
    <div className="wings" data-open={open} data-kind={subject?.kind}>
      <section className="wing left" data-open={open && k === now} inert={!open} aria-label="About">
        <Frame shape="slab" />
        <div className="body" key={k?.key}><p className="tag-tab">{k?.tag}</p>{k?.left}</div>
      </section>
      <section className="wing right" data-open={open && s === now} inert={!open} aria-label="Record">
        <Frame shape="screen" />
        <div className="body" key={s?.key}><div className="strip"><Aure>survey record</Aure><Blocks seed={s?.seed ?? 1} /></div><div className="scroll">{s?.right}</div></div>
        <Triangles />
      </section>
    </div>
  )
})
