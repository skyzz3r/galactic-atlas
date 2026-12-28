import { memo, useEffect, useRef, useState } from 'react'
import type { Planet } from '../types.ts'
import type { Galaxy } from '../galaxy/scene.ts'
import { Frame, trace } from './frame.tsx'
import { figure } from './Wings.tsx'

/** Call `fn` after each frame in which the view changed. */
function useFrames(galaxy: Galaxy | null, fn: () => void) {
  const f = useRef(fn)
  f.current = fn
  useEffect(() => { if (!galaxy) return; const tick = () => f.current(); tick(); galaxy.ticks.add(tick); return () => { galaxy.ticks.delete(tick) } }, [galaxy])
}
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/**
 * The glass the galaxy is seen through: one outline round the whole view, broken for the
 * logo and the console, with two working scales let into its sides. Left reads height
 * above the galactic plane, right reads heading. They move because the camera does.
 */
export const Hud = memo(function Hud({ galaxy }: { galaxy: Galaxy | null }) {
  const [[w, h], size] = useState(() => [innerWidth, innerHeight])
  useEffect(() => { const on = () => size([innerWidth, innerHeight]); addEventListener('resize', on); return () => removeEventListener('resize', on) }, [])
  const height = useRef<SVGGElement>(null), tape = useRef<SVGGElement>(null), now = useRef({ y: 0, a: 0 })
  const m = 13, top = h * 0.3, bot = h * 0.66, span = bot - top, x = 9

  useFrames(galaxy, () => {
    const v = galaxy?.view
    if (!v || !height.current || !tape.current) return
    // Height on a log scale: beside a world at the foot, the whole galaxy at the head.
    const k = Math.max(0, Math.min(1, Math.log(v.dist) / Math.log(640))), s = now.current
    s.y += (bot - k * span - (s.y || bot)) * 0.26 + (s.y ? 0 : bot)
    s.a = v.tunnel > 0.5 ? s.a + 0.17 : s.a + Math.atan2(Math.sin(v.bearing - s.a), Math.cos(v.bearing - s.a)) * 0.29
    height.current.setAttribute('transform', `translate(0 ${s.y.toFixed(1)})`)
    tape.current.setAttribute('transform', `translate(0 ${((((s.a / (2 * Math.PI)) % 1) + 1) % 1) * -26 * 12})`)
  })
  if (w < 900) return null

  const side = (f: (x: number) => number) => trace([[f(w / 2 - 107), m], [f(m + 30), m], [f(m), m + 30], [f(m), top - 26], [f(m + x), top - 26 + x], [f(m + x), bot + 26 - x], [f(m), bot + 26], [f(m), h - m - 30], [f(m + 30), h - m], [f(w / 2 - Math.min(500, w * 0.42)), h - m]], 3, false)
  const id = (v: number) => v, flip = (v: number) => w - v
  const elbow = (f: (x: number) => number) => `M${f(m)} ${m + 96}V${m + 30}L${f(m + 30)} ${m}H${f(m + 104)}M${f(m)} ${h - m - 84}V${h - m - 30}L${f(m + 30)} ${h - m}H${f(m + 84)}`
  return (
    <svg className="hud" width={w} height={h} aria-hidden>
      <defs><clipPath id="tape"><rect x={w - 60} y={top} width={60} height={span} /></clipPath></defs>
      {[id, flip].map((f, i) => <g key={i}><path className="line" d={side(f)} pathLength={1} /><g className="heavy"><path className="spill hot" d={elbow(f)} /><path className="spill hot far" d={elbow(f)} /><path d={elbow(f)} /></g></g>)}
      <g className="scale">
        {Array.from({ length: 41 }, (_, i) => <path key={i} d={`M${m + x + 4} ${top + (span * i) / 40}h${i % 10 ? (i % 5 ? 5 : 8) : 13}`} />)}
        <g ref={height}><path className="pin" d={`M${m + x + 20} 0l8 -5v10z`} /></g>
      </g>
      <g className="scale" clipPath="url(#tape)">
        <g ref={tape}>
          {Array.from({ length: 12 * 3 + 6 }, (_, i) => { const y = top + i * 26 - 26; return <g key={i}><path d={`M${w - m - x - 4} ${y}h-12M${w - m - x - 4} ${y + 6.500}h-5M${w - m - x - 4} ${y + 13}h-7M${w - m - x - 4} ${y + 19.500}h-5`} /><text className="aure" x={w - m - x - 21} y={y + 3.500} textAnchor="end">{LETTERS[(i % 12) * 2]}</text></g> })}
        </g>
      </g>
      <path className="pin" d={`M${w - m - x - 1} ${(top + bot) / 2}l7 -5v10z`} />
    </svg>
  )
})

/**
 * The watch room the map is seen from (scripts/blender/bridge.py): the same window twice,
 * by its own lamps and by the light of hyperspace. Going down to a world, the view passes
 * out through the glass; in a jump you are back behind it, and the room turns blue.
 * Off until asked for (V), and until then nothing of it is loaded.
 */
export function Bridge({ galaxy, on }: { galaxy: Galaxy | null; on: boolean }) {
  const [asked, ask] = useState(false)
  // Its pictures are unpacked first: a layer that waits for one holds up the whole page, map and all.
  useEffect(() => {
    if (!on || asked) return
    let live = true
    Promise.all(['bridge', 'bridge-jump', 'shade'].map((f) => { const i = new Image(); i.src = `${import.meta.env.BASE_URL}img/${f}.webp`; return i.decode().catch(() => {}) })).then(() => { if (live) ask(true) })
    return () => { live = false }
  }, [on, asked])
  return asked && <Room galaxy={galaxy} on={on} />
}
function Room({ galaxy, on }: { galaxy: Galaxy | null; on: boolean }) {
  const box = useRef<HTMLDivElement>(null), jump = useRef<HTMLDivElement>(null)
  useFrames(galaxy, () => {
    const v = galaxy?.view, el = box.current
    if (!v || !el || !jump.current) return
    const k = Math.max(0, Math.min(1, (Math.log(v.dist) - 2.9) / 1.7)), s = v.streak > 0 ? v.tunnel : k * k * (3 - 2 * k)
    // Never quite 0: the browser drops the picture of a layer at 0, and the next jump would wait 50 ms for it.
    el.style.opacity = String(Math.max(0.001, Math.min(1, s * 1.6)))
    el.style.transform = `scale(${(1 + 0.55 * (1 - s)).toFixed(4)})`
    jump.current.style.opacity = String(Math.max(0.001, v.tunnel))
    el.style.setProperty('--shade', String(1 - v.tunnel))
  })
  return <div className="bridge" data-on={on} aria-hidden><div ref={box}><div /><div className="jump" ref={jump} /></div></div>
}

export type Trip = { from: Planet; to: Planet; id: number }
const ly = (a: Planet, b: Planet) => Math.hypot(a.x - b.x, a.z - b.z) * 500

/** The course being flown, on a track that fills as you go. One square is 5,000 light years. */
export function Track({ trip, open, galaxy }: { trip: Trip | null; open: boolean; galaxy: Galaxy | null }) {
  const kept = useRef(trip), run = useRef<HTMLDivElement>(null), left = useRef<HTMLElement>(null)
  if (trip) kept.current = trip
  const t = kept.current
  useFrames(galaxy, () => {
    if (!open || !run.current || !t) return
    const k = galaxy?.view.k ?? 1, e = Math.min(1, k * 1.12)
    run.current.style.setProperty('--k', String(e))
    const far = Math.round((ly(t.from, t.to) * (1 - e)) / 100) * 100
    if (left.current) left.current.textContent = far > 0 ? `${figure(far)} light years` : 'Arriving'
  })
  return (
    <div className="track" data-open={open} aria-hidden>
      <Frame shape="arrow" />
      <div className="run" ref={run}><i /></div>
      <b>{t?.from.name}</b><em ref={left} /><b>{t?.to.name}</b>
    </div>
  )
}
