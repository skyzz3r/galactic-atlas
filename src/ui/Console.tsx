import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Lanes, Planet } from '../types.ts'
import type { Subject } from '../App.tsx'
import type { Layers } from '../galaxy/scene.ts'
import { REGION_ORDER, colorOf, shortName } from '../regions.ts'
import { typeOf } from './Wings.tsx'
import { Frame, Key } from './frame.tsx'
import { Aure, Blocks, Ticks } from './parts.tsx'

export const LAYERS: { key: keyof Layers; label: string; hint: string }[] = [
  { key: 'labels', label: 'World names', hint: 'L' },
  { key: 'routes', label: 'Hyperlanes', hint: 'R' },
  { key: 'regions', label: 'Region borders', hint: 'B' },
  { key: 'grid', label: 'Galactic grid', hint: 'G' },
  { key: 'haze', label: 'Stars and dust', hint: 'S' },
  { key: 'backdrop', label: 'Source map', hint: 'P' },
  { key: 'bridge', label: 'Ship\u2019s bridge', hint: 'V' },
  { key: 'life', label: 'Passing ships', hint: 'T' },
]
/** Narrow enough to sit under a twelfth of the ruler. */
const BRIEF: Record<string, string> = { 'Expansion Region': 'Expansion', 'Corporate Sector': 'Corporate', 'Unknown Regions': 'Unknown', 'Hutt Space': 'Hutt', 'Bothan Space': 'Bothan' }

type Look = { galaxy: number; bloom: number; plate: number }
type Props = {
  planets: Planet[]
  routes: Lanes['routes']
  subject: Subject
  /** Down beside a world, where the regions are out of sight. */
  beside: boolean
  onWorld: (p: Planet) => void
  onRoute: (n: number) => void
  onRegion: (name: string) => void
  onPeek: (name: string | null) => void
  onHome: () => void
  layers: Layers
  onLayers: (l: Partial<Layers>) => void
  /** The pointer is over the source map key. */
  onSoon: () => void
  look: Look
  onLook: (l: Partial<Look>) => void
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 18 18" aria-hidden>{children}</svg>

/**
 * Search, ranked rather than filtered: a prefix match beats one in the middle, and
 * notability breaks the tie, so "cor" offers Coruscant and Corellia before Corsin.
 */
function Search({ planets, onWorld }: { planets: Planet[]; onWorld: (p: Planet) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => {
    const s = fold(q.trim())
    if (s.length < 2) return []
    return planets
      .flatMap((p) => { const i = fold(p.name).indexOf(s); return i < 0 ? [] : [{ p, score: (i === 0 ? 1000 : 500 - i * 8) + p.n * 40 - p.name.length }] })
      .sort((a, b) => b.score - a.score).slice(0, 7).map((o) => o.p)
  }, [q, planets])
  useEffect(() => setActive(0), [q])
  useEffect(() => {
    const slash = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); input.current?.focus() } }
    addEventListener('keydown', slash)
    return () => removeEventListener('keydown', slash)
  }, [])
  const go = (p: Planet) => { onWorld(p); setOpen(false); setQ(''); input.current?.blur() }
  const show = open && q.trim().length >= 2

  return (
    <div className="search" data-hot={show} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <Frame shape="arrow" />
      <Icon><circle cx="8" cy="8" r="4.75" /><path d="m11.6 11.6 3.4 3.4" /></Icon>
      <input
        ref={input} value={q} placeholder="Find a world" aria-label="Find a world" role="combobox" aria-expanded={show} aria-controls="hits" aria-autocomplete="list" autoComplete="off" spellCheck={false}
        aria-activedescendant={show && hits[active] ? `hit-${hits[active].id}` : undefined}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          // The list opens upwards with the best match nearest the field.
          if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)) }
          else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
          else if (e.key === 'Enter' && hits[active]) go(hits[active])
          else if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else input.current?.blur() }
        }}
      />
      <kbd aria-hidden>/</kbd>
      <div className="tray hits" id="hits" role="listbox" data-open={show} inert={!show}>
        <Frame shape="screen" />
        {show && !hits.length && <p>No world by that name on this map.</p>}
        {hits.map((p, i) => (
          <button key={p.id} id={`hit-${p.id}`} role="option" tabIndex={-1} aria-selected={i === active} onPointerEnter={() => setActive(i)} onClick={() => go(p)}>
            <i className="dot" style={{ background: colorOf(p.region) }} /><span>{p.name}</span><small>{typeOf(p)}</small><b>{p.grid}</b>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Everything you can operate, in one place, on the centre line. */
export default memo(function Console({ planets, routes, subject, beside, onWorld, onRoute, onRegion, onPeek, onHome, layers, onLayers, onSoon, look, onLook }: Props) {
  const [tray, setTray] = useState<'routes' | 'display' | null>(null)
  const box = useRef<HTMLElement>(null)
  const counts = useMemo(() => { const c = new Map<string, number>(); for (const p of planets) c.set(p.region, (c.get(p.region) ?? 0) + 1); return c }, [planets])
  const list = useMemo(() => [...routes].sort((a, b) => a.n - b.n), [routes])

  useEffect(() => {
    if (!tray) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setTray(null) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setTray(null) } }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc, true) }
  }, [tray])
  const flip = (t: 'routes' | 'display') => setTray((v) => (v === t ? null : t))
  const slider = (id: keyof Look, label: string, max: number) => <label key={id}>{label}<input type="range" min={0} max={max} step={0.01} value={look[id]} onChange={(e) => onLook({ [id]: +e.target.value })} /></label>

  return (
    <footer className="console" ref={box}>
      <div className="ruler" data-open={!beside} inert={beside} role="group" aria-label="Regions, from the Core outwards" onPointerLeave={() => onPeek(null)}>
        {REGION_ORDER.map((r, i) => (
          <button key={r} className="seg" style={{ '--c': colorOf(r), '--i': i } as CSSProperties} aria-pressed={subject?.kind === 'region' && subject.name === r} data-dim={subject?.kind === 'region' && subject.name !== r} title={`${shortName(r)}: ${counts.get(r) ?? 0}`} onPointerEnter={(e) => { if (e.pointerType === 'mouse') onPeek(r) }} onFocus={(e) => { if (e.target.matches(':focus-visible')) onPeek(r) }} onBlur={() => onPeek(null)} onClick={() => onRegion(r)}>
            <i><Ticks /></i><span>{BRIEF[r] ?? shortName(r)}</span>
          </button>
        ))}
      </div>

      <div className="deck">
        <Frame shape="chassis" />
        <div className="tray routes" data-open={tray === 'routes'} inert={tray !== 'routes'} aria-label="Named routes">
          <Frame shape="screen" />
          <div className="strip"><Aure>hyperspace trade routes</Aure><Blocks seed={11} n={14} /></div>
          <div className="scroll">{list.map((r, i) => <button key={r.n} style={{ '--i': i % 11, '--j': Math.floor(i / 11) } as CSSProperties} data-main={r.main} aria-pressed={subject?.kind === 'route' && subject.n === r.n} onClick={() => { onRoute(r.n); setTray(null) }}><i className="num">{r.n}</i>{r.name}</button>)}</div>
        </div>
        <div className="tray display" data-open={tray === 'display'} inert={tray !== 'display'} aria-label="Display">
          <Frame shape="screen" />
          <div className="strip"><Aure>display</Aure><Blocks seed={5} n={8} /></div>
          <div className="scroll">
            {LAYERS.map((l) => <button key={l.key} className="switch" aria-pressed={layers[l.key]} onClick={() => onLayers({ [l.key]: !layers[l.key] })}><i><u /><u /><u /></i>{l.label}<kbd>{l.hint}</kbd></button>)}
            <div className="sliders">{slider('galaxy', 'Galaxy light', 2)}{slider('bloom', 'Glow', 1.2)}{slider('plate', 'Source map', 1)}</div>
            <p>Drag to orbit, scroll to zoom, right-drag to pan. Any key skips a jump.</p>
            <p>Ships by others, adapted for the map: <a href="https://sketchfab.com/3d-models/venator-class-star-destroyer-ff65cd3c27234615a3b68088f67e99e4" target="_blank" rel="noreferrer">Venator Class Star Destroyer</a> by ForkyForklift and <a href="https://sketchfab.com/3d-models/general-grievous-munificent-ship-7348997beef0429dbd87038ef2d46622" target="_blank" rel="noreferrer">General Grievous Munificent Ship</a> by Cpt.Kirk, <a href="https://sketchfab.com/3d-models/star-wars-gr-75-medium-transport-071b158d02c044ee9b431aeb28b85b6a" target="_blank" rel="noreferrer">GR-75 Medium Transport</a> by Daniel and <a href="https://sketchfab.com/3d-models/u-55-loadlifter-tlj-resistance-transport-a2ba853ccabc45418a5f213c5b4b6516" target="_blank" rel="noreferrer">U-55 Loadlifter</a> by Blue-Six6, all <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>; <a href="https://sketchfab.com/3d-models/nu-class-shuttle-starwars-cw-acef1a618d36439397c9408cf33d7230" target="_blank" rel="noreferrer">Nu-Class Shuttle</a> by eemil and <a href="https://www.thingiverse.com/thing:2976952" target="_blank" rel="noreferrer">Hammerhead Corvette</a> by Snickett, both <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noreferrer">CC BY-NC</a>; <a href="https://sketchfab.com/3d-models/star-wars-cr90-corvette-6356d19e87494ad8b6f55d0f0e9ec8a7" target="_blank" rel="noreferrer">CR90 Corvette</a> by Heataker, Sketchfab Free Standard.</p>
          </div>
        </div>

        <Key label="Trade routes" aria-expanded={tray === 'routes'} onClick={() => flip('routes')} icon={<><circle cx="4" cy="13.500" r="1.750" /><circle cx="14" cy="4.500" r="1.750" /><path d="M5.600 12.600C9 11 6.500 7.500 12.300 5.200" /></>} />
        <Key label="Source map" aria-pressed={layers.backdrop} disabled={beside} onPointerEnter={onSoon} onFocus={onSoon} onClick={() => onLayers({ backdrop: !layers.backdrop })} icon={<path d="M2.500 4.500 6.800 3l4.400 1.500L15.500 3v10.500L11.200 15l-4.400-1.500L2.500 15zM6.800 3v10.500M11.200 4.500V15" />} />
        <Search planets={planets} onWorld={(p) => { setTray(null); onWorld(p) }} />
        <Key label="Display" aria-expanded={tray === 'display'} onClick={() => flip('display')} icon={<><path d="M2.500 5.500h6M12.500 5.500h3M2.500 12.500h3M9.500 12.500h6" /><circle cx="10.500" cy="5.500" r="1.900" /><circle cx="7.500" cy="12.500" r="1.900" /></>} />
        <Key label="Whole galaxy" onClick={onHome} icon={<><circle cx="9" cy="9" r="1.500" /><path d="M9 4.200c3.200 0 5.300 2 5.300 4.600M9 13.800c-3.200 0-5.300-2-5.300-4.600M4.400 6.300C5.600 3.600 8.300 2 11.200 2.300M13.600 11.700c-1.200 2.700-3.900 4.300-6.800 4" /></>} />
      </div>
    </footer>
  )
})
