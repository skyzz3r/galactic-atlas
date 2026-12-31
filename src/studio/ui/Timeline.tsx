/**
 * Everything over time: the camera's keys, whatever else carries keys, the layers, the sounds.
 *
 * Bars can be moved, trimmed and put in another order; keys can be dragged. Things stick to the
 * playhead, to seconds and to each other's ends unless Alt is held. The playhead is moved by
 * hand each frame, outside React.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as Pe } from 'react'
import { LAYERS, sceneProp, isKeyed, titleOf, type CamKey, type Key, type Layer, type Project, type Sound } from '../model.ts'
import { store, useOf, useProject, type Pick } from '../store.ts'
import { I, Icon, Tool, useDesk } from './controls.tsx'

/** Width of the names on the left. */
export const HEAD = innerWidth <= 900 ? 128 : 196
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(t % 1 ? 1 : 0).padStart(t % 1 ? 4 : 2, '0')}`
const VIAS: Record<string, string> = { cut: 'cut', jump: 'hyperspace', dip: 'fade', flash: 'flash', whip: 'whip', route: 'route', lanes: 'lanes' }

/** Follow a pointer from press to release. */
function drag(e: Pe, move: (dx: number, e: PointerEvent) => void, done?: (moved: boolean) => void) {
  if (e.button !== 0) return
  e.preventDefault(); e.stopPropagation()
  const x = e.clientX; let moved = false
  const go = (v: PointerEvent) => { const dx = v.clientX - x; if (!moved && Math.abs(dx) < 3) return; moved = true; move(dx, v) }
  const up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); store.rest(); done?.(moved) }
  addEventListener('pointermove', go); addEventListener('pointerup', up); addEventListener('pointercancel', up)
}

/** Every moment worth sticking to, except those of the thing being moved. */
function stops(p: Project, t: number, skip: string) {
  const out = [0, p.dur, t, ...p.marks.map((m) => m.t)]
  for (const l of p.layers) if (l.id !== skip) out.push(l.start, l.end)
  for (const s of p.sounds) if (s.id !== skip) out.push(s.start, s.end)
  if (skip !== 'cam') for (const k of p.cam) out.push(k.t)
  return out
}
const stick = (v: number, at: number[], zoom: number, fps: number, free: boolean) => {
  const near = free ? undefined : at.reduce<number | undefined>((b, s) => (Math.abs(s - v) * zoom < 7 && (b === undefined || Math.abs(s - v) < Math.abs(b - v)) ? s : b), undefined)
  return near ?? Math.round(v * fps) / fps
}

type Lane = { zoom: number; sel: Pick }
const isSel = (sel: Pick, kind: 'layer' | 'sound', id: string) => sel?.kind === kind && sel.id === id

const Bar = memo(function Bar({ it, kind, title, zoom, on, keys }: { it: Layer | Sound; kind: 'layer' | 'sound'; title: string; zoom: number; on: boolean; keys?: number[] }) {
  const { player } = useDesk(), layer = kind === 'layer' ? (it as Layer) : null
  const put = (start: number, end: number, from?: number) => (kind === 'layer' ? store.layer(it.id, (l) => ({ ...l, start, end }), `${it.id}.time`) : store.sound(it.id, (s) => ({ ...s, start, end, from: from ?? s.from }), `${it.id}.time`))
  const shift = (e: Pe, how: 'move' | 'left' | 'right') => {
    store.select({ kind, id: it.id })
    if (layer?.lock) return
    const p = store.project, at = stops(p, player.t, it.id), { start, end } = it, from = kind === 'sound' ? (it as Sound).from : 0, long = kind === 'sound' ? player.waves.get((it as Sound).src)?.duration ?? 1e9 : 1e9
    drag(e, (dx, v) => {
      const d = dx / zoom
      if (how === 'move') { const len = end - start, a = stick(start + d, at, zoom, p.fps, v.altKey), b = stick(end + d, at, zoom, p.fps, v.altKey) - len, s = Math.max(kind === 'sound' ? 0 : -len + 0.1, Math.abs(a - start - d) <= Math.abs(b - start - d) ? a : b); put(s, s + len) }
      else if (how === 'left') { const s = Math.min(end - 0.1, Math.max(kind === 'sound' ? Math.max(0, start - from) : -60, stick(start + d, at, zoom, p.fps, v.altKey))); put(s, end, from + s - start) }
      else put(start, Math.min(start + long - from, Math.max(start + 0.1, stick(end + d, at, zoom, p.fps, v.altKey))))
    })
  }
  const len = it.end - it.start, fade = layer ? [layer.in.k === 'none' ? 0 : layer.in.d, layer.out.k === 'none' ? 0 : layer.out.d] : [(it as Sound).fadeIn, (it as Sound).fadeOut]
  return (
    <div className="clip" data-kind={layer ? LAYERS[layer.type].group : 'Sound'} data-on={on} data-off={it.off} data-lock={layer?.lock} role="button" tabIndex={-1} aria-label={`${title}, ${clock(it.start)} to ${clock(it.end)}`} style={{ left: it.start * zoom, width: Math.max(4, len * zoom) }} onPointerDown={(e) => shift(e, 'move')}>
      {!layer && <Wave s={it as Sound} w={len * zoom} />}
      <svg className="ramps" preserveAspectRatio="none" viewBox="0 0 100 10" aria-hidden><path d={`M0 0H${(fade[0] / len) * 100}L0 10zM100 0H${100 - (fade[1] / len) * 100}L100 10z`} /></svg>
      <b>{title}</b>
      {keys?.map((k, i) => <i key={i} style={{ left: k * zoom }} />)}
      <span className="trim l" onPointerDown={(e) => shift(e, 'left')} /><span className="trim r" onPointerDown={(e) => shift(e, 'right')} />
    </div>
  )
})

/** The loudness of a sound, over its bar. */
function Wave({ s, w }: { s: Sound; w: number }) {
  const { player } = useDesk(), box = useRef<HTMLCanvasElement>(null), [, again] = useState(0)
  useEffect(() => player.onState(() => again((n) => n + 1)), [player])
  const buf = player.waves.get(s.src)
  useEffect(() => {
    const c = box.current, x = c?.getContext('2d')
    if (!c || !x || !buf) return
    const W = (c.width = Math.max(1, Math.min(4000, Math.round(w)))), H = (c.height = 30), d = buf.getChannelData(0), a = s.from * buf.sampleRate, n = (s.end - s.start) * buf.sampleRate
    x.fillStyle = '#ffd9a0'
    for (let i = 0; i < W; i++) { let m = 0; const from = Math.floor(a + (n * i) / W), to = Math.min(d.length, Math.floor(a + (n * (i + 1)) / W)), hop = Math.max(1, Math.floor((to - from) / 60)); for (let j = from; j < to; j += hop) m = Math.max(m, Math.abs(d[j])); const h = Math.max(1, m * H); x.fillRect(i, (H - h) / 2, 1, h) }
  }, [buf, s.from, s.start, s.end, w])
  return <canvas ref={box} className="wave" aria-hidden />
}

/** A row of keys that can be picked up. */
function Keys({ keys, zoom, picked, onPick, onMove, onDrop, name }: { keys: { t: number }[]; zoom: number; picked?: number; onPick?: (i: number) => void; onMove: (i: number, t: number) => void; onDrop: (i: number) => void; name: string }) {
  const { player } = useDesk()
  return <>{keys.map((k, i) => (
    <button key={i} type="button" className="knob" data-on={picked === i} style={{ left: k.t * zoom }} aria-label={`${name}, key at ${clock(k.t)}`} title="Drag to move. Double-click or Delete to remove."
      onPointerDown={(e) => { const p = store.project, at = stops(p, player.t, 'cam'), from = k.t; onPick?.(i); drag(e, (dx, v) => onMove(i, Math.max(0, stick(from + dx / zoom, at, zoom, p.fps, v.altKey))), (moved) => { if (!moved) player.seek(from) }) }}
      onDoubleClick={() => onDrop(i)} onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); onDrop(i) } }} />
  ))}</>
}

/** Move one key in time. Keys may pass each other; `i` follows the one being held. */
export const retime = <T extends { t: number }>(keys: T[], i: number, t: number) => { const lo = i > 0 ? keys[i - 1].t : 0, hi = i + 1 < keys.length ? keys[i + 1].t : Infinity; return keys.map((k, j) => (j === i ? { ...k, t: Math.min(hi, Math.max(lo, t)) } : k)) }
export const dropCam = (i: number) => { store.edit((p) => (p.cam.length > 1 ? { ...p, cam: p.cam.filter((_, j) => j !== i) } : p)); store.select(null) }

const Camera = memo(function Camera({ cam, zoom, sel }: { cam: CamKey[] } & Lane) {
  return (
    <div className="track cam">
      {cam.map((k, i) => { const n = cam[i + 1]; if (!n || n.t - k.t < 0.01) return null; const via = n.via?.k ?? 'move', still = !['move', 'route', 'lanes', 'jump'].includes(via); return <span key={i} className="span" data-via={still ? 'still' : via} style={{ left: k.t * zoom, width: (n.t - k.t) * zoom }}>{(n.t - k.t) * zoom > 62 && VIAS[via] && !still ? VIAS[via] : ''}</span> })}
      {cam.map((k, i) => k.via && 'd' in k.via ? <span key={`v${i}`} className="hide" style={{ left: (k.t - k.via.d / 2) * zoom, width: k.via.d * zoom }} title={VIAS[k.via.k]} /> : null)}
      <Keys name="Camera" keys={cam} zoom={zoom} picked={sel?.kind === 'cam' ? sel.i : undefined} onPick={(i) => store.select({ kind: 'cam', i })} onMove={(i, t) => store.edit((p) => ({ ...p, cam: retime(p.cam, i, t) }), `cam.${i}.t`)} onDrop={dropCam} />
    </div>
  )
})

const inner = (l: Layer) => [...new Set(Object.values(l.p).flatMap((v) => (isKeyed(v) ? (v as { t: number }[]).map((k) => k.t) : [])))]

export default function Timeline({ zoom, setZoom }: { zoom: number; setZoom: (z: number) => void }) {
  const { player, byId } = useDesk(), p = useProject(), sel = useOf(() => store.sel), head = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), ruler = useRef<HTMLCanvasElement>(null)
  const width = Math.max(p.dur * zoom + 220, 600), rows = useMemo(() => [...p.layers].reverse(), [p.layers]), autos = Object.entries(p.scene).filter(([, v]) => isKeyed(v)) as [string, Key[]][]
  const name = useCallback((l: Layer) => titleOf(l, (id) => byId.get(id)?.name), [byId])

  // The playhead, and keeping it in view while playing.
  useEffect(() => player.onFrame(() => {
    if (!head.current || !box.current) return
    head.current.style.transform = `translateX(${(player.t * zoom).toFixed(1)}px)`
    if (!player.playing) return
    const b = box.current, x = player.t * zoom - b.scrollLeft, room = b.clientWidth - HEAD
    if (x > room - 40 || x < 0) b.scrollLeft = Math.max(0, player.t * zoom - 60)
  }), [player, zoom])

  // Marks a sensible distance apart, whatever the zoom.
  useEffect(() => {
    const c = ruler.current, x = c?.getContext('2d')
    if (!c || !x) return
    const dpr = Math.min(2, devicePixelRatio), w = Math.min(16000, width); c.width = w * dpr; c.height = 26 * dpr; c.style.width = `${w}px`; x.scale(dpr, dpr)
    const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60].find((s) => s * zoom >= 58) ?? 60, sub = step / (step === 0.2 || step === 2 ? 4 : 5)
    x.font = '500 11px "Libre Franklin", sans-serif'; x.textBaseline = 'middle'
    for (let i = 0; i * sub * zoom < w; i++) { const t = i * sub, big = Math.abs(t / step - Math.round(t / step)) < 1e-6; x.fillStyle = t > p.dur + 1e-6 ? '#333a41' : big ? '#cfe9f0' : '#5c6a72'; x.fillRect(Math.round(t * zoom), big ? 15 : 20, 1, big ? 11 : 6); if (big) x.fillText(clock(+t.toFixed(2)), t * zoom + 5, 9) }
  }, [zoom, width, p.dur])

  const scrub = (e: Pe) => {
    const r = ruler.current!.getBoundingClientRect(), to = (x: number, free: boolean) => { const q = store.project, t = (x - r.left) / zoom; player.seek(free ? t : stick(t, stops(q, -9, '').filter((s) => s !== -9), zoom, q.fps, false)) }
    const was = player.playing; player.pause(); to(e.clientX, true)
    drag(e, (_, v) => to(v.clientX, v.altKey), () => { if (was) player.play() })
  }
  const wheel = useCallback((e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const b = box.current!, x = e.clientX - b.getBoundingClientRect().left - HEAD, t = (b.scrollLeft + x) / zoom, z = Math.min(400, Math.max(4, zoom * Math.exp(-e.deltaY * 0.0022)))
    setZoom(z); requestAnimationFrame(() => { b.scrollLeft = t * z - x })
  }, [zoom, setZoom])
  useEffect(() => { const b = box.current!; b.addEventListener('wheel', wheel, { passive: false }); return () => b.removeEventListener('wheel', wheel) }, [wheel])

  /** Drag a layer's name up or down to put it over or under another. */
  const sort = (e: Pe, l: Layer) => {
    store.select({ kind: 'layer', id: l.id })
    if (e.button !== 0) return
    const y = e.clientY, from = p.layers.findIndex((x) => x.id === l.id); let done = 0
    const go = (v: PointerEvent) => { const by = -Math.round((v.clientY - y) / 30); if (by === done) return; done = by; store.edit((q) => { const rest = q.layers.filter((x) => x.id !== l.id), at = Math.max(0, Math.min(rest.length, from + by)); return { ...q, layers: [...rest.slice(0, at), q.layers.find((x) => x.id === l.id)!, ...rest.slice(at)] } }, `sort.${l.id}`) }
    const up = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', up); store.rest() }
    addEventListener('pointermove', go); addEventListener('pointerup', up)
  }
  const end = (e: Pe) => { const from = p.dur; drag(e, (dx, v) => { const q = store.project; store.edit((x) => ({ ...x, dur: Math.max(0.5, stick(from + dx / zoom, stops(x, player.t, '').filter((s) => s !== x.dur), zoom, q.fps, v.altKey)) }), 'dur') }) }

  return (
    <div className="timeline" ref={box} onPointerDown={(e) => { if ((e.target as HTMLElement).classList.contains('track')) { store.select(null); scrub(e) } }} style={{ '--head': `${HEAD}px` } as CSSProperties}>
      <div className="sheet" style={{ width: width + HEAD }}>
        <div className="line top"><div className="cap" /><div className="ruler-row" onPointerDown={scrub} aria-hidden><canvas ref={ruler} />{p.marks.map((m, i) => <span key={i} className="flagmark" style={{ left: m.t * zoom }} title={`${m.name}. Double-click to remove.`} onPointerDown={(e) => { e.stopPropagation(); player.seek(m.t) }} onDoubleClick={() => store.edit((q) => ({ ...q, marks: q.marks.filter((x) => x !== m) }))}>{m.name}</span>)}</div></div>
        <div className="line"><button type="button" className="cap" onClick={() => store.show('camera')}><Icon d={I.camera} size={15} /><span>Camera</span></button><Camera cam={p.cam} zoom={zoom} sel={sel} /></div>
        {autos.map(([k, keys]) => (
          <div className="line thin" key={k}><div className="cap"><Icon d={I.key} size={11} /><span>{sceneProp.get(k)!.label}</span><Tool d={I.bin} name={`Stop animating ${sceneProp.get(k)!.label}`} onClick={() => store.edit((q) => ({ ...q, scene: { ...q.scene, [k]: keys[0].v } }))} /></div>
            <div className="track auto"><Keys name={sceneProp.get(k)!.label} keys={keys} zoom={zoom} onMove={(i, t) => store.edit((q) => ({ ...q, scene: { ...q.scene, [k]: retime(q.scene[k] as Key[], i, t) } }), `scene.${k}.${i}`)} onDrop={(i) => store.edit((q) => { const left = (q.scene[k] as Key[]).filter((_, j) => j !== i); return { ...q, scene: { ...q.scene, [k]: left.length > 1 ? left : left[0]?.v ?? keys[0].v } } })} /></div></div>
        ))}
        {rows.map((l) => (
          <div className="line" key={l.id} data-on={isSel(sel, 'layer', l.id)}>
            <div className="cap grab" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('button')) sort(e, l) }}><span title={name(l)}>{name(l)}</span><Tool d={I.lock} name="Lock" on={!!l.lock} onClick={() => store.layer(l.id, (x) => ({ ...x, lock: !x.lock }))} /><Tool d={l.off ? I.off : I.eye} name={l.off ? 'Show' : 'Hide'} on={!l.off} onClick={() => store.layer(l.id, (x) => ({ ...x, off: !x.off }))} /></div>
            <div className="track"><Bar it={l} kind="layer" title={name(l)} zoom={zoom} on={isSel(sel, 'layer', l.id)} keys={inner(l)} /></div>
          </div>
        ))}
        {p.sounds.map((s) => (
          <div className="line" key={s.id} data-on={isSel(sel, 'sound', s.id)}>
            <div className="cap" onPointerDown={() => store.select({ kind: 'sound', id: s.id })}><Icon d={I.wave} size={15} /><span title={s.name}>{s.name}</span><Tool d={s.off ? I.off : I.eye} name={s.off ? 'Turn on' : 'Mute'} on={!s.off} onClick={() => store.sound(s.id, (x) => ({ ...x, off: !x.off }))} /></div>
            <div className="track"><Bar it={s} kind="sound" title={s.name} zoom={zoom} on={isSel(sel, 'sound', s.id)} /></div>
          </div>
        ))}
        <div className="heads"><div className="after" style={{ left: p.dur * zoom }}><span onPointerDown={end} title="Drag to change the length" /></div><div className="playhead" ref={head}><i /></div></div>
      </div>
    </div>
  )
}
