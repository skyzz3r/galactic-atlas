import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Lanes, Planet, RegionShape } from './types.ts'
import { REGION_ORDER, shortName } from './regions.ts'
import type { Galaxy, Layers } from './galaxy/scene.ts'
import type { GridMeta } from './galaxy/overlays.ts'
import { addresses, exitsOf, slug, slugOf, type Exit } from './data/network.ts'
import Console, { LAYERS } from './ui/Console.tsx'
import Wings, { figure } from './ui/Wings.tsx'
import Exits from './ui/Exits.tsx'
import Title, { warm } from './ui/Title.tsx'
import Wordmark from './ui/Wordmark.tsx'
import { Holo } from './ui/frame.tsx'
import { Bridge, Hud, Track, type Trip } from './ui/Hud.tsx'
import Home from './ui/Home.tsx'
import { Frame, Key } from './ui/frame.tsx'

/** Only fetched when somebody wants it. */
const Studio = lazy(() => import('./studio/ui/Studio.tsx'))
/** Should the studio not load, or break, the map under it goes on. */
class Guard extends Component<{ children: ReactNode; onLeave: () => void }, { why: string }> {
  state = { why: '' }
  static getDerivedStateFromError(e: Error) { return { why: String(e?.message ?? e) } }
  render() { return this.state.why ? <div className="studio-wait" role="alert"><p className="fail">The studio stopped. Your project was saved up to a second ago.<small>{this.state.why}</small></p><button className="key" onClick={this.props.onLeave}><span className="face">Back to the map</span></button></div> : this.props.children }
}
const atStudio = () => location.hash.startsWith('#studio')

/** What the map is about right now. Nothing means the whole galaxy. */
export type Subject = { kind: 'world'; id: number } | { kind: 'route'; n: number } | { kind: 'region'; name: string } | null
type Loaded = { planets: Planet[]; lanes: Lanes; meta: GridMeta; shapes: RegionShape[]; Galaxy: typeof Galaxy }

const B = import.meta.env.BASE_URL
const NONE: Planet[] = []
const json = (f: string) => fetch(`${B}data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}.json: HTTP ${r.status}`); return r.json() })
/** Asked for at once, side by side. The scene comes apart from the interface, so the first line need not wait for it. */
const files = Promise.all([json('planets'), json('lanes'), json('meta'), json('regions'), import('./galaxy/scene.ts')])
files.catch(() => {}) // App shows it
const opened = performance.now()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const SEEN = 'opening-seen'
const seen = () => { try { return !!sessionStorage.getItem(SEEN) } catch { return false } }

export default function App() {
  const [data, setData] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState('')
  /** The film's own order: the line, the title, the galaxy. */
  const [stage, setStage] = useState<'line' | 'title' | 'map'>('line')
  /** The title played, and is now the badge at the head: it must not be drawn in a second time. */
  const [landed, setLanded] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const galaxy = useRef<Galaxy | null>(null)
  const cell = useRef<HTMLElement>(null)
  const under = useRef<HTMLElement>(null)

  /** Where we are going, and what the wings show. They differ while travelling. */
  const [subject, setSubject] = useState<Subject>(null)
  const [shown, setShown] = useState<Subject>(null)
  const [open, setOpen] = useState(false)
  const [away, setAway] = useState(false)
  const now = useRef<Subject>(null)
  const depth = useRef(0)
  /** The course being flown between two worlds, for the track above the console. */
  const [trip, setTrip] = useState<Trip | null>(null)
  const chrome = useRef<HTMLDivElement>(null)

  const [peek, setPeek] = useState<string | null>(null)
  const [studio, setStudio] = useState(false), directing = useRef(false)
  directing.current = studio
  const [layers, setLayers] = useState<Layers>({ grid: true, routes: true, regions: true, labels: true, haze: true, bridge: false, life: true })
  const [look, setLook] = useState({ galaxy: 1, bloom: 0.42 })

  useEffect(() => {
    let live = true
    // The region names are drawn into textures, so their face has to be in first.
    const face = Promise.race([Promise.all([document.fonts.load('400 40px "Sofia Sans Extra Condensed"'), document.fonts.load('300 40px "Sofia Sans Extra Condensed"')]), wait(2500)]).catch(() => {})
    // Aurebesh is only drawn if this computer has it.
    document.fonts.load("10px 'Aurebesh Local'").then((f) => document.documentElement.classList.toggle('aurebesh', f.length > 0)).catch(() => {})
    // Building the map stops the page for a second on a new machine: the line has to be on the screen before that.
    const painted = Promise.race([new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), wait(1000)])
    Promise.all([files, face, painted])
      .then(([[planets, lanes, meta, shapes, scene]]) => { if (live) setData({ planets, lanes, meta, shapes, Galaxy: scene.Galaxy }) })
      .catch((e) => { if (live) setFailed(String(e.message ?? e)) })
    return () => { live = false }
  }, [])

  const planets = data?.planets ?? NONE
  /** One object for as long as the data stays: the studio starts over with a new one. */
  const ground = useMemo(() => data && { planets: data.planets, lanes: data.lanes, regions: data.shapes }, [data])
  const world = useCallback((s: Subject) => (s?.kind === 'world' ? planets.find((p) => p.id === s.id) ?? null : null), [planets])

  /** The ways out of a world. */
  const ways = useCallback((id: number): { exit: Exit; to: Planet }[] => {
    const i = planets.findIndex((p) => p.id === id)
    return i < 0 || !data ? [] : exitsOf(data.lanes, i).map((exit) => ({ exit, to: planets[exit.to] }))
  }, [data, planets])

  const waysRef = useRef(ways)
  waysRef.current = ways

  const address = useCallback((s: Subject) => {
    if (s?.kind === 'world') { const p = planets.find((q) => q.id === s.id); return p ? `#world/${slugOf(p, planets)}` : '' }
    if (s?.kind === 'route') return `#route/${slug(data!.lanes.routes.find((r) => r.n === s.n)!.name)}`
    return s ? `#region/${slug(shortName(s.name))}` : ''
  }, [planets, data])
  const worlds = useMemo(() => addresses(planets), [planets])
  const locate = useCallback((hash: string): Subject => {
    const [kind, name] = hash.replace(/^#/, '').split('/')
    if (kind === 'world') { const id = worlds().get(name); return id === undefined ? null : { kind, id } }
    if (kind === 'route') { const r = data!.lanes.routes.find((x) => slug(x.name) === name); return r ? { kind, n: r.n } : null }
    if (kind === 'region') { const r = REGION_ORDER.find((x) => slug(shortName(x)) === name); return r ? { kind, name: r } : null }
    return null
  }, [worlds, data])

  /** Every change of subject comes through here: interface out, camera moves, interface in. */
  const go = useCallback((next: Subject, o: { push?: boolean; home?: boolean } = {}) => {
    const g = galaxy.current, was = now.current
    if (!g || !data) return
    if (o.push !== false && address(next) !== address(was)) { history.pushState(null, '', address(next) || location.pathname + location.search); depth.current++ }
    now.current = next
    setOpen(false); setAway(false); setPeek(null); setSubject(next)
    const from = was?.kind === 'world' && next?.kind === 'world' && was.id !== next.id ? planets.find((q) => q.id === was.id) : undefined, to = next?.kind === 'world' ? planets.find((q) => q.id === next.id) : undefined
    const course = from && to ? { from, to, id: performance.now() } : null
    setTrip(course)
    const cue = () => {
      setShown(next); setOpen(!!next)
      if (!course) return
      // Everything on the bridge takes the stop.
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) chrome.current?.animate([{ transform: 'none' }, { transform: 'translate(3px, -7px) scale(1.006)' }, { transform: 'translate(-2px, 3px)' }, { transform: 'translate(1px, -1px)' }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' })
      setTimeout(() => setTrip((t) => (t?.id === course.id ? null : t)), 700)
    }
    if (next?.kind !== 'route') g.showRoute(null)
    g.highlight(next?.kind === 'region' ? next.name : null)
    g.restrict(next?.kind === 'region' ? (p) => p.region === next.name : null)
    if (next?.kind === 'world') {
      const p = planets.find((q) => q.id === next.id)
      if (!p) return
      const lane = was?.kind === 'world' ? ways(was.id).find((w) => w.to.id === p.id) : undefined
      if (was?.kind === 'world' && was.id === next.id) g.dive(p, cue)
      else if (lane) g.ride(p, lane.exit, cue)
      else g.jump(p, cue)
    } else if (next?.kind === 'route') {
      const r = data.lanes.routes.find((x) => x.n === next.n)!
      g.showRoute({ pts: r.pts, ids: r.stops.map((i) => planets[i].id) }, cue)
    } else if (next) g.showRegion(next.name, cue)
    else if (o.home) g.resetView(cue)
    else g.surface(cue)
  }, [data, planets, ways, address])
  const goRef = useRef(go)
  goRef.current = go
  const visit = useCallback((p: Planet) => goRef.current({ kind: 'world', id: p.id }), [])
  const route = useCallback((n: number) => goRef.current({ kind: 'route', n }), [])
  const region = useCallback((name: string) => goRef.current({ kind: 'region', name }), [])
  /** On the ruler a second press lets go. */
  const flip = useCallback((name: string) => goRef.current(now.current?.kind === 'region' && now.current.name === name ? null : { kind: 'region', name }), [])
  const onLayers = useCallback((l: Partial<Layers>) => setLayers((p) => ({ ...p, ...l })), [])
  const onLook = useCallback((l: Partial<typeof look>) => setLook((p) => ({ ...p, ...l })), [])
  const home = useCallback(() => goRef.current(null, { home: true }), [])
  /** The studio has an address of its own, so Back leaves it. */
  const leaveStudio = useCallback(() => { if (depth.current > 0) history.back(); else { history.replaceState(null, '', location.pathname + location.search); setStudio(false) } }, [])
  const openStudio = useCallback(() => { history.pushState(null, '', '#studio'); depth.current++; setStudio(true) }, [])
  /** One step back the way you came; past the first step, up to the map. */
  const back = useCallback(() => { if (depth.current > 0) history.back(); else goRef.current(null) }, [])

  // Written straight to the DOM: this fires every frame the pointer moves.
  const onCell = useCallback((c: string | null, p: Planet | null) => {
    if (cell.current) cell.current.textContent = c ?? ''
    if (under.current) under.current.textContent = p ? `${p.name}, ${shortName(p.region)}` : ''
  }, [])
  // An empty click lets go of a route or a region. Beside a world it does nothing:
  // being thrown back to the map for missing a moon is not what anyone meant.
  const onPick = useCallback((p: Planet | null) => { if (p) visit(p); else if (now.current && now.current.kind !== 'world') goRef.current(null) }, [visit])

  // Built once the data is in.
  useEffect(() => {
    if (!data || !canvas.current || !overlay.current || galaxy.current) return
    const g = (galaxy.current = new data.Galaxy({ canvas: canvas.current, overlay: overlay.current, planets, lanes: data.lanes, regions: data.shapes, meta: data.meta, ways: (p) => waysRef.current(p.id).map((w) => w.exit.pts), onPick, onCell, onNear: (n) => setAway(!n) }))
    // The first line of the film stays up while the scene is made ready behind it, and leaves as the title begins.
    const again = seen() || !!location.hash
    if (!again) warm().catch(() => {})
    // The first figure written out costs 15 ms: not in the frame you arrive on.
    figure(0)
    Promise.all([again ? g.built : g.overture, again ? 0 : wait(900 - (performance.now() - opened))]).then(() => {
      if (galaxy.current !== g) return
      const start = locate(location.hash)
      if (atStudio()) setStudio(true)
      if (start || seen() || atStudio()) { setStage('map'); if (start) goRef.current(start, { push: false }) }
      else {
        setStage('title'); setLanded(true)
        try { sessionStorage.setItem(SEEN, '1') } catch { /* private window: it simply plays again */ }
        g.opening(() => setStage('map'))
      }
    })
    return () => { galaxy.current?.dispose(); galaxy.current = null }
  }, [data, onPick, onCell])

  useEffect(() => {
    const pop = () => {
      depth.current = Math.max(0, depth.current - 1)
      if (atStudio()) { setStudio(true); return }
      const to = locate(location.hash), was = now.current
      // Out of the studio, the map is as it was left; only a lit route has to be lit again.
      if (directing.current) { setStudio(false); if (JSON.stringify(to) === JSON.stringify(was) && to?.kind !== 'route') return; setTimeout(() => goRef.current(to, { push: false })); return }
      goRef.current(to, { push: false })
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [locate])

  useEffect(() => { galaxy.current?.setLayers(layers) }, [layers, data])
  useEffect(() => { galaxy.current?.setLook(look) }, [look, data])
  useEffect(() => { galaxy.current?.highlight(peek ?? (subject?.kind === 'region' ? subject.name : null)) }, [peek, subject])

  // Pulling back from a world puts its record away; routes and regions are read from up here.
  const wings = open && !(away && subject?.kind === 'world')
  const [homely, setHomely] = useState(false)
  // The home panels wait until the map has all but come to rest (the way back takes 1.5 s): unfolding them costs frames.
  useEffect(() => { if (subject || stage !== 'map') { setHomely(false); return } const t = setTimeout(() => setHomely(true), 1300); return () => clearTimeout(t) }, [subject, stage])
  // Tell the scene where the interface is, so names are never placed under it.
  useEffect(() => {
    if (!data) return
    const measure = () => galaxy.current?.setSafeArea([...document.querySelectorAll('.masthead > *, .console, .wing[data-open="true"]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0))
    const t = setTimeout(measure, 200)
    addEventListener('resize', measure)
    return () => { clearTimeout(t); removeEventListener('resize', measure) }
  }, [data, stage, wings, shown, homely])

  useEffect(() => {
    // Any key or click cuts a long journey, or the opening, short.
    const cut = () => galaxy.current?.hurry()
    const key = (e: KeyboardEvent) => {
      if (directing.current) return
      cut()
      const t = e.target
      if (e.key === 'Escape' && !e.defaultPrevented) { if (now.current) back() }
      if ((t instanceof HTMLElement && t.matches('input, textarea, select, [contenteditable]')) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key.toLowerCase() === 'h') home()
      const hit = LAYERS.find((l) => l.hint.toLowerCase() === e.key.toLowerCase())
      if (hit) setLayers((prev) => ({ ...prev, [hit.key]: !prev[hit.key] }))
    }
    addEventListener('keydown', key)
    addEventListener('pointerdown', cut)
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', cut) }
  }, [back, home])

  const at = world(shown), beside = subject?.kind === 'world' && !away
  const exits = useMemo(() => (at ? ways(at.id).slice(0, 10) : []), [at, ways])

  return (
    <div className="app" data-stage={stage} data-landed={landed} data-beside={beside} data-studio={studio}>
      {data && (
        <>
          <canvas ref={canvas} className="stage" aria-label="Interactive 3D map of the Star Wars galaxy. Use the search box to reach any world by name." />
          <div ref={overlay} className="overlay" aria-hidden />
          {at && subject?.kind === 'world' && subject.id === at.id && open && <Exits key={at.id} list={exits} galaxy={galaxy.current} onGo={visit} />}

          <Holo />
          <Bridge galaxy={galaxy.current} on={layers.bridge && stage === 'map'} />
          <div className="chrome" ref={chrome} data-away={!!trip}>
            <Hud galaxy={galaxy.current} />
            <Wings subject={shown} open={wings} planets={planets} lanes={data.lanes} world={at} onWorld={visit} onRoute={route} onRegion={region} />
            <Home open={homely} galaxy={galaxy.current} planets={planets} lanes={data.lanes} onWorld={visit} onRoute={route} />

            <header className="masthead">
              <div className="where">
                <Key label="Back" hint="Esc" lamps={false} data-on={!!subject} inert={!subject} onClick={back} icon={<path d="M11 3.500 5.500 9l5.500 5.500" />} />
                <p data-on={!subject}><Frame shape="tab" /><b ref={cell} /><span ref={under} /></p>
              </div>
              <button className="mark" onClick={home} aria-label="Galactic Atlas, show the whole galaxy"><Wordmark /></button>
            </header>

            <Track trip={trip} open={!!trip} galaxy={galaxy.current} />
            <Console
              planets={planets} routes={data.lanes.routes} subject={subject} beside={beside}
              onWorld={visit} onRoute={route} onRegion={flip} onPeek={setPeek} onHome={home} onStudio={openStudio}
              layers={layers} onLayers={onLayers} look={look} onLook={onLook}
            />
          </div>
          <p className="sr" role="status">{wings && at ? `Arrived at ${at.name}` : ''}</p>
        </>
      )}
      {studio && data && galaxy.current && <Guard onLeave={leaveStudio}><Suspense fallback={<div className="studio-wait">Opening the studio</div>}><Studio galaxy={galaxy.current} world={ground!} about={subject?.kind === 'world' ? { id: subject.id } : subject?.kind === 'route' ? { route: subject.n } : subject ? { region: subject.name } : {}} onClose={leaveStudio} /></Suspense></Guard>}
      {stage !== 'map' && (
        <div className="opening" role="status">
          {failed
            ? <p className="fail">The star charts did not load. Check your connection, then reload the page.<small>{failed}</small></p>
            : stage === 'line' && (location.hash || seen()) ? <Wordmark className="hold" />
            : <>{stage === 'title' && <Title />}<p className="line-one" data-said={stage === 'title'}>A long time ago in a galaxy far,<br />far away....</p></>}
        </div>
      )}
    </div>
  )
}
