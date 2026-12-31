/** The studio's small controls: numbers you can drag, keys, colours, and ways to name a place on the map. */
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Planet } from '../../types.ts'
import { colorOf, REGION_ORDER, shortName } from '../../regions.ts'
import { FONTS } from '../gfx/index.ts'
import type { Ground } from '../recipes.ts'
import type { Player } from '../player.ts'
import { keep } from '../shelf.ts'
import { store } from '../store.ts'

export type Desk = { player: Player; ground: Ground; byId: Map<number, Planet>; say: (t: string, bad?: boolean) => void }
export const DeskContext = createContext<Desk>(null as never)
export const useDesk = () => useContext(DeskContext)

export const Icon = ({ d, size = 18 }: { d: string; size?: number }) => <svg className="ic" viewBox="0 0 18 18" width={size} height={size} aria-hidden><path d={d} /></svg>
export const I = {
  play: 'M5 3.500v11l9-5.500z', pause: 'M5.500 3.500v11M12.500 3.500v11', start: 'M4 3.500v11M14 3.500 6.500 9l7.500 5.500z', end: 'M14 3.500v11M4 3.500 11.500 9 4 14.500z', prev: 'M11 4.500 6 9l5 4.500', next: 'M7 4.500 12 9l-5 4.500', loop: 'M4 8a5 5 0 0 1 9-2.500M14 10a5 5 0 0 1-9 2.500M13.500 2.500v3.200h-3.200M4.500 15.500v-3.200h3.200',
  undo: 'M6.500 4 3 7.500 6.500 11M3.500 7.500H11a3.500 3.500 0 0 1 0 7H8', redo: 'M11.500 4 15 7.500 11.500 11M14.500 7.500H7a3.500 3.500 0 0 0 0 7h3', eye: 'M2 9s2.600-4.500 7-4.500S16 9 16 9s-2.600 4.500-7 4.500S2 9 2 9zM9 7.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600z', off: 'M3 3l12 12M7.300 4.700C7.800 4.600 8.400 4.500 9 4.500c4.400 0 7 4.500 7 4.500a11 11 0 0 1-2 2.400M4.500 6A11 11 0 0 0 2 9s2.600 4.500 7 4.500c1 0 2-.2 2.800-.6',
  lock: 'M5 8V6a4 4 0 0 1 8 0v2M4 8h10v7H4z', bin: 'M4 5.500h10M7 5.500V3.500h4v2M5.500 5.500l.7 9h5.600l.7-9', plus: 'M9 3.500v11M3.500 9h11', copy: 'M6.500 6.500h8v8h-8zM11.500 6.500v-3h-8v8h3', cut: 'M9 3v12M5 6 2.500 9 5 12M13 6l2.500 3-2.500 3', close: 'M4 4l10 10M14 4 4 14', camera: 'M2.500 5.500h8.500v7H2.500zM11 8l4.500-2.500v7L11 10', shot: 'M2.500 5.500h3l1.300-2h4.400l1.300 2h3v9h-13zM9 7.300a2.600 2.600 0 1 1 0 5.200 2.600 2.600 0 0 1 0-5.200z', down: 'M9 3v8M5.500 8 9 11.500 12.500 8M3.500 14.500h11', folder: 'M2.500 5h4.500l1.500 2h7v7.500h-13z', layers: 'M9 3 2.500 6.500 9 10l6.500-3.500zM3 9.800 9 13l6-3.200M3 12.300 9 15.500l6-3.200', sun: 'M9 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM9 2v1.500M9 14.500V16M2 9h1.500M14.500 9H16M4 4l1 1M13 13l1 1M14 4l-1 1M5 13l-1 1', wave: 'M2.500 9h1.500l1.500-4 2.500 8 2.500-10 2 8 1.500-2h2', link: 'M7.500 10.500l3-3M8 5.500l1.800-1.800a3 3 0 0 1 4.300 4.300L12.300 9.800M10 12.500l-1.800 1.800a3 3 0 0 1-4.300-4.300L5.700 8.200', tune: 'M3 5h6M13 5h2M3 13h2M9 13h6M11 3.200v3.600M7 11.200v3.600', film: 'M3 3.500h12v11H3zM6 3.500v11M12 3.500v11M3 7h3M3 11h3M12 7h3M12 11h3', guides: 'M3 3.500h12v11H3zM7 3.500v11M11 3.500v11M3 7.200h12M3 10.800h12', full: 'M3 7V3.500h4M11 3.500h4V7M15 11v3.500h-4M7 14.500H3V11', magnet: 'M4.500 3.500v6a4.500 4.500 0 0 0 9 0v-6M4.500 6.500h3M10.500 6.500h3M7.500 3.500v6a1.500 1.500 0 0 0 3 0v-6', up: 'M9 15V4M5 8l4-4 4 4', key: 'M9 3.500 14.500 9 9 14.500 3.500 9z', world: 'M9 3a6 6 0 1 1 0 12A6 6 0 0 1 9 3zM3.200 7.500h11.600M3.200 10.500h11.600M9 3c-4 4-4 8 0 12 4-4 4-8 0-12', help: 'M9 2.500a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM7 7.200a2 2 0 1 1 2.900 1.900c-.6.300-.9.700-.9 1.400M9 12.600v.1',
}

/** A button with only a picture on it, and its name on hover. */
export const Tool = ({ d, name, hint, on, ...rest }: { d: string; name: string; hint?: string; on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className="tool" title={hint ? `${name} (${hint})` : name} aria-label={name} aria-pressed={on} {...rest}><Icon d={d} /></button>

/** The time at the playhead, for panels: at once when still, ten times a second while playing. */
export function useTime() {
  const { player } = useDesk(), [t, set] = useState(player.t)
  useEffect(() => { let last = 0; return player.onFrame(() => { const now = performance.now(); if (player.playing && now - last < 100) return; last = now; set(player.t) }) }, [player])
  return t
}

const neat = (v: number, step: number) => { const d = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3; return (Math.round(v / step) * step).toFixed(d).replace(/^-0(\.0+)?$/, '0') }
/** A number: type it, drag it sideways, or slide it. Shift drags ten times finer. */
export const NumBox = memo(function NumBox({ value, min, max, step, unit, label, onChange }: { value: number; min: number; max: number; step: number; unit?: string; label: string; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null), grip = useRef<{ x: number; v: number; moved: boolean } | null>(null), box = useRef<HTMLInputElement>(null)
  const put = (v: number) => onChange(Math.min(max, Math.max(min, +neat(v, step))))
  const done = () => { if (draft !== null) { const v = parseFloat(draft.replace(',', '.')); if (Number.isFinite(v)) put(v) } setDraft(null); store.rest() }
  return (
    <span className="numbox" onPointerDown={(e) => { if (document.activeElement === box.current) return; grip.current = { x: e.clientX, v: value, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault() }}
      onPointerMove={(e) => { const g = grip.current; if (!g) return; const dx = e.clientX - g.x; if (!g.moved && Math.abs(dx) < 3) return; g.moved = true; put(g.v + dx * Math.max(step, (max - min) / 400) * (e.shiftKey ? 0.1 : 1)) }}
      onPointerUp={() => { const g = grip.current; grip.current = null; store.rest(); if (g && !g.moved) { box.current?.focus(); box.current?.select() } }}>
      <input ref={box} aria-label={label} inputMode="decimal" value={draft ?? neat(value, step)} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => setDraft(e.target.value)} onBlur={done}
        onKeyDown={(e) => { if (e.key === 'Enter') { done(); box.current?.blur() } else if (e.key === 'Escape') { setDraft(null); box.current?.blur() } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setDraft(null); put(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) } e.stopPropagation() }} />
      {unit && <u>{unit}</u>}
    </span>
  )
})
export function Slider({ value, min, max, step, label, onChange }: { value: number; min: number; max: number; step: number; label: string; onChange: (v: number) => void }) {
  const at = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100
  return <input className="slide" type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--at': `${at}%` } as React.CSSProperties} onChange={(e) => onChange(+e.target.value)} onPointerUp={() => store.rest()} />
}

/** Is the studio on a phone, with its panels one above the other? The same width as in studio.css. */
const narrow = matchMedia('(max-width: 900px), (max-width: 960px) and (max-height: 500px)')
export const usePhone = () => useSyncExternalStore((f) => { narrow.addEventListener('change', f); return () => narrow.removeEventListener('change', f) }, () => narrow.matches)

export type KeyState = 'none' | 'some' | 'here'
/** The diamond that makes a value change over time. */
export const Diamond = ({ state, onClick, name }: { state: KeyState; onClick: () => void; name: string }) => <button type="button" className="diamond" data-state={state} onClick={onClick} title={state === 'here' ? 'Remove the key here' : state === 'some' ? 'Add a key here' : 'Animate this'} aria-label={`${state === 'here' ? 'Remove key' : 'Add key'}: ${name}`}><svg viewBox="0 0 10 10" aria-hidden><path d="M5 .8 9.200 5 5 9.200.8 5z" /></svg></button>

export const Row = ({ label, tip, keys, children, onReset, block }: { label: string; tip?: string; keys?: ReactNode; children: ReactNode; onReset?: () => void; block?: boolean }) => (
  <div className="row" data-block={block}><span className="lbl" title={tip ?? (onReset ? 'Double-click to set it back' : undefined)} onDoubleClick={onReset}>{label}</span><div className="val">{children}</div>{keys ?? <span />}</div>
)

export const Choose = ({ value, of, onChange, label }: { value: string; of: readonly (readonly [string, string])[]; onChange: (v: string) => void; label: string }) => <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{of.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
export const Flag = ({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) => <button type="button" role="switch" aria-checked={value} aria-label={label} className="flag" onClick={() => onChange(!value)}><i /></button>
export const Bar = ({ value, of, onChange, label }: { value: string; of: readonly (readonly [string, string])[]; onChange: (v: string) => void; label: string }) => <div className="bar" role="radiogroup" aria-label={label}>{of.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>

const PALETTE = ['#f5ebcd', '#ffffff', '#cfe9f0', '#4bd5ee', '#3f9cf5', '#ffd81f', '#ffb56b', '#ff3b30', '#9ccf5a', '#b48ad0', '#0a0c0f', '#000000']
export function Colour({ value, onChange, label, none }: { value: string | null; onChange: (v: string | null) => void; label: string; none?: string }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null)
  useAway(box, open, () => setOpen(false))
  return (
    <span className="colour" ref={box}>
      <button type="button" className="chip" aria-label={`${label}: ${value ?? none}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}><i style={{ background: value ?? 'linear-gradient(135deg, #333 45%, #ff3b30 45% 55%, #333 55%)' }} />{value ?? none}</button>
      {open && <span className="pop swatches">{PALETTE.map((c) => <button key={c} type="button" style={{ background: c }} aria-label={c} onClick={() => { onChange(c); store.rest() }} />)}<label>Any colour<input type="color" value={value ?? '#ffffff'} onChange={(e) => onChange(e.target.value)} /></label>{none && <button type="button" className="wide" onClick={() => { onChange(null); setOpen(false) }}>{none}</button>}</span>}
    </span>
  )
}
/** Close something when the pointer goes down elsewhere, or on Escape. */
export function useAway(box: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const f = useRef(close); f.current = close
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) f.current() }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); f.current() } }
    addEventListener('pointerdown', down, true); addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', esc, true) }
  }, [box, open])
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
/** Find a world by name. Best match first, the better known one on a tie. */
export function WorldPick({ value, onPick, label, clear, hold = 'Find a world' }: { value: number | null; onPick: (id: number | null) => void; label: string; clear?: boolean; hold?: string }) {
  const { ground, byId } = useDesk(), [q, setQ] = useState<string | null>(null), [at, setAt] = useState(0), box = useRef<HTMLSpanElement>(null), field = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => { const s = fold((q ?? '').trim()); const list = s ? ground.planets.flatMap((p) => { const i = fold(p.name).indexOf(s); return i < 0 ? [] : [{ p, k: (i === 0 ? 1000 : 500 - i * 8) + p.n * 40 - p.name.length }] }) : ground.planets.filter((p) => p.n > 0.7).map((p) => ({ p, k: p.n })); return list.sort((a, b) => b.k - a.k).slice(0, 8).map((o) => o.p) }, [q, ground])
  useAway(box, q !== null, () => setQ(null))
  const go = (p: Planet) => { onPick(p.id); setQ(null); field.current?.blur() }
  return (
    <span className="worldpick" ref={box}>
      <Icon d={I.world} size={15} />
      <input ref={field} aria-label={label} placeholder={hold} value={q ?? (value !== null ? byId.get(value)?.name ?? '' : '')} spellCheck={false} autoComplete="off" onFocus={(e) => { setQ(''); setAt(0); e.target.select() }} onChange={(e) => { setQ(e.target.value); setAt(0) }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(a + 1, hits.length - 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)) } else if (e.key === 'Enter' && hits[at]) go(hits[at]); else if (e.key === 'Escape') { setQ(null); field.current?.blur() } }} />
      {clear && value !== null && q === null && <button type="button" aria-label="Clear" onClick={() => onPick(null)}><Icon d={I.close} size={12} /></button>}
      {q !== null && <span className="pop hitlist" role="listbox">{hits.map((p, i) => <button key={p.id} type="button" role="option" aria-selected={i === at} onPointerEnter={() => setAt(i)} onPointerDown={(e) => { e.preventDefault(); go(p) }}><i style={{ background: colorOf(p.region) }} />{p.name}<small>{p.grid}</small></button>)}{!hits.length && <em>No world by that name on this map.</em>}</span>}
    </span>
  )
}
export function WorldsPick({ value, onChange, label }: { value: number[]; onChange: (ids: number[]) => void; label: string }) {
  const { byId } = useDesk()
  return <div className="many">{value.map((id, i) => <span key={`${id}-${i}`} className="bit">{byId.get(id)?.name ?? '?'}<button type="button" aria-label={`Remove ${byId.get(id)?.name}`} onClick={() => onChange(value.filter((_, j) => j !== i))}><Icon d={I.close} size={10} /></button></span>)}<WorldPick key={value.length} value={null} label={label} hold="Add a world" onPick={(id) => { if (id !== null) onChange([...value, id]) }} /></div>
}
export const RegionPick = ({ value, onChange, label, none }: { value: string | null; onChange: (v: string | null) => void; label: string; none?: string }) => <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>{none && <option value="">{none}</option>}{REGION_ORDER.map((r) => <option key={r} value={r}>{shortName(r)}</option>)}</select>
export function RoutePick({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const { ground } = useDesk(), list = useMemo(() => [...ground.lanes.routes].sort((a, b) => a.n - b.n), [ground])
  return <select aria-label={label} value={value} onChange={(e) => onChange(+e.target.value)}>{list.map((r) => <option key={r.n} value={r.n}>{r.n}. {r.name}</option>)}</select>
}
export function FontPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { say } = useDesk(), file = useRef<HTMLInputElement>(null), known = FONTS.some((f) => f.name === value)
  const add = async (f: File) => { try { const id = await keep(f), name = `own:${id}:${f.name.replace(/\.\w+$/, '')}`; await useFont(name, f); onChange(name) } catch { say('That font file could not be read.', true) } }
  return <><select aria-label="Font" value={known ? value : 'other'} onChange={(e) => { if (e.target.value === 'file') file.current?.click(); else if (e.target.value === 'name') { const n = prompt('Name of a font installed on this computer'); if (n?.trim()) onChange(n.trim()) } else onChange(e.target.value) }}>
    {FONTS.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}{!known && <option value="other">{value.startsWith('own:') ? value.split(':')[2] : value}</option>}<option value="name">A font on this computer…</option><option value="file">A font file…</option></select>
    <input ref={file} type="file" accept=".ttf,.otf,.woff,.woff2" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void add(f); e.target.value = '' }} /></>
}
/** Make a font the user brought known to the page, under the name the project uses for it. */
export async function useFont(name: string, file: Blob) { const f = new FontFace(name, await file.arrayBuffer()); await f.load(); document.fonts.add(f) }
export function PicturePick({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const file = useRef<HTMLInputElement>(null)
  return <><button type="button" className="btn" onClick={() => file.current?.click()}>{value ? 'Replace' : 'Choose a file'}</button><input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void keep(f).then(onChange); e.target.value = '' }} /></>
}
