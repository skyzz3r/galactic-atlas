import { memo, useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { Lanes, Planet } from '../types.ts'
import type { Galaxy } from '../galaxy/scene.ts'
import { WRECKED } from '../data/network.ts'
import { shortName } from '../regions.ts'
import { Frame } from './frame.tsx'
import { Aure, Blocks, Decode, Ticks } from './parts.tsx'
import { typeOf } from './Wings.tsx'

type Props = { open: boolean; galaxy: Galaxy | null; planets: Planet[]; base: Planet[]; lanes: Lanes; onWorld: (p: Planet) => void; onRoute: (n: number) => void }

/** Either side of the whole map: a world to start from, and the routes that serve the most worlds. */
export default memo(function Home({ open, galaxy, planets, base, lanes, onWorld, onRoute }: Props) {
  // Known by sight, so the portrait is a likeness and not a guess.
  const known = useMemo(() => planets.filter((p) => p.look?.src === 'canon' && p.n > 0.5 && !WRECKED.has(p.name) && (!p.kind || p.kind === 'world')), [planets])
  const [pick, setPick] = useState(() => Math.floor(Math.random() * 997))
  const world = known[pick % Math.max(1, known.length)], calls = useMemo(() => (world ? lanes.routes.filter((r) => r.stops.some((i) => base[i].id === world.id)).length : 0), [world, lanes, base])
  // A different world each time you come back to the map.
  useEffect(() => { if (!open) { galaxy?.point(null); const t = setTimeout(() => setPick((v) => v + 1), 600); return () => clearTimeout(t) } }, [open, galaxy])
  // Asked for as soon as the world is picked, so it is there before the panels are.
  const [face, setFace] = useState('')
  useEffect(() => { let live = true; setFace(''); if (world) galaxy?.portrait(world).then((url) => { if (live) setFace(url) }); return () => { live = false } }, [galaxy, world])
  const busy = useMemo(() => lanes.routes.map((r) => ({ r, n: new Set(r.stops).size })).sort((a, b) => b.n - a.n).slice(0, 6), [lanes])
  if (!world) return null

  return (
    <div className="wings home" data-kind="home" data-open={open}>
      <section className="wing left" data-open={open} inert={!open} aria-label="Featured world" onPointerEnter={() => galaxy?.point(world)} onPointerLeave={() => galaxy?.point(null)} onFocus={() => galaxy?.point(world)} onBlur={() => galaxy?.point(null)}>
        <Frame shape="slab" />
        <div className="body" key={world.id}>
          <p className="tag-tab">{world.grid}</p>
          <div className="face">{face && <img src={face} alt="" />}</div>
          <h2 className="name"><Decode text={world.name} delay={420} step={40} /></h2>
          <p className="kind">{typeOf(world)}, {shortName(world.region)}</p>
          <p className="quiet">{calls ? `${calls} trade ${calls === 1 ? 'route calls' : 'routes call'} here.` : 'Off the named trade routes.'}</p>
          <button className="go" aria-label={`Go to ${world.name}`} onClick={() => onWorld(world)}><Frame shape="arrow" /><span>Go there</span></button>
        </div>
      </section>
      <section className="wing right" data-open={open} inert={!open} aria-label="Busiest trade routes">
        <Frame shape="screen" />
        <div className="body">
          <div className="strip"><Aure>lane traffic</Aure><Blocks seed={23} n={7} /></div>
          <h2>Busiest trade routes</h2>
          <ol className="busy">{busy.map(({ r, n }, i) => <li key={r.n} style={{ '--i': i, '--f': n / busy[0].n } as CSSProperties}><button onClick={() => onRoute(r.n)}><i className="num">{r.n}</i><span>{r.name}</span><b title="Worlds on this route">{n}</b><Ticks /></button></li>)}</ol>
        </div>
      </section>
    </div>
  )
})
