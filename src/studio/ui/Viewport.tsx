/**
 * The picture, and taking hold of it.
 *
 * Dragging turns the camera and leaves a key at the playhead (or, with automatic keys off, just
 * looks around). Titles and cards are dragged where they stand. A click on a world offers what
 * one mostly wants to do with it.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Pe } from 'react'
import { fieldsOf, layer, val, type Layer, type Pose } from '../model.ts'
import { addShot, SHOTS, type About } from '../recipes.ts'
import { store, useOf, useProject } from '../store.ts'
import { I, Icon, useDesk } from './controls.tsx'

export type Guides = 'none' | 'thirds' | 'safe'
const RAD = Math.PI / 180
const has = (l: Layer, k: string) => fieldsOf(l.type).some((f) => f.k === k)

/** Put the camera where it is held: over the key at the playhead, or as a new one. */
export function setCam(pose: Pose, on: number | null, t: number, fps: number) {
  store.edit((p) => {
    const v = { ...pose, az: pose.az - p.style.drift * RAD * t }, near = 0.6 / fps, i = p.cam.findIndex((k) => Math.abs(k.t - t) < near)
    if (i >= 0) return { ...p, cam: p.cam.map((k, j) => (j === i ? { ...k, pose: v, on } : k)) }
    const after = p.cam.findIndex((k) => k.t > t), at = after < 0 ? p.cam.length : after
    return { ...p, cam: [...p.cam.slice(0, at), { t, pose: v, on, e: 'soft' }, ...p.cam.slice(at)] }
  }, `hold.${t.toFixed(2)}`)
  const i = store.project.cam.findIndex((k) => Math.abs(k.t - t) < 0.6 / fps)
  if (i >= 0) store.select({ kind: 'cam', i })
}

export default function Viewport({ auto, guides, about, onHeld }: { auto: boolean; guides: Guides; about: () => About; onHeld: (v: boolean) => void }) {
  const { player, ground, byId, say } = useDesk(), p = useProject(), sel = useOf(() => store.sel), cell = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), flat = useRef<HTMLCanvasElement>(null), mark = useRef<HTMLDivElement>(null)
  const [chip, setChip] = useState<{ id: number; x: number; y: number } | null>(null), [lines, setLines] = useState<{ x?: number; y?: number }>({})

  // The engine's own canvas lies under the page and is moved to fit, so nothing has to be copied.
  useLayoutEffect(() => {
    const c = player.stage.parts.canvas, el = cell.current!, was = c.getAttribute('style')
    player.attach(flat.current!)
    const fit = () => {
      const r = el.getBoundingClientRect(), k = Math.min((r.width - 24) / p.w, (r.height - 20) / p.h), w = Math.max(2, Math.floor(p.w * k)), h = Math.max(2, Math.floor(p.h * k)), x = Math.round(r.left + (r.width - w) / 2), y = Math.round(r.top + (r.height - h) / 2)
      Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, right: 'auto', bottom: 'auto' })
      Object.assign(frame.current!.style, { left: `${x - r.left}px`, top: `${y - r.top}px`, width: `${w}px`, height: `${h}px` })
      player.fit(w, h)
    }
    fit()
    const ro = new ResizeObserver(fit); ro.observe(el)
    return () => { ro.disconnect(); if (was === null) c.removeAttribute('style'); else c.setAttribute('style', was) }
  }, [player, p.w, p.h])

  // The outline of what is selected follows it from frame to frame.
  useEffect(() => player.onFrame(() => {
    const m = mark.current, b = sel?.kind === 'layer' ? player.boxes.get(sel.id) : undefined
    if (!m) return
    m.style.display = b ? '' : 'none'
    if (b) { const { W, H } = player.stage; Object.assign(m.style, { left: `${((b.x - b.w / 2) / W) * 100}%`, top: `${((b.y - b.h / 2) / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%`, transform: `rotate(${b.rot}deg)` }) }
  }), [player, sel, p])
  useEffect(() => { setChip(null) }, [p.id])

  /** A pointer's place in frame units. */
  const spot = (e: { clientX: number; clientY: number }) => { const r = frame.current!.getBoundingClientRect(), { W, H } = player.stage; return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H, k: W / r.width } }
  const hit = (x: number, y: number) => {
    for (let i = p.layers.length - 1; i >= 0; i--) { const l = p.layers[i], b = player.boxes.get(l.id); if (!b || l.lock || l.off) continue; const a = -b.rot * RAD, dx = x - b.x, dy = y - b.y, u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); if (Math.abs(u) <= b.w / 2 + 6 && Math.abs(v) <= b.h / 2 + 6) return l }
    return null
  }
  const held = (): Pose | null => {
    const k = player.take
    if (!k || k.tunnel > 0 || k.streak > 0) { say('The camera is in hyperspace here. Move the playhead to before or after the jump.', true); return null }
    return { ...k.pose }
  }
  const hold = (v: Pose) => {
    const on = player.stage.beside(v)
    if (auto) { const next = store.project.cam.find((k) => k.t > player.t + 0.02); if (next?.via?.k === 'jump' && !store.project.cam.some((k) => Math.abs(k.t - player.t) < 0.02)) { player.free = v; onHeld(true) } else setCam(v, on, player.t, store.project.fps) } else { player.free = v; onHeld(true) }
    player.redraw()
  }

  const down = (e: Pe<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.chipbox')) return
    setChip(null); (document.activeElement as HTMLElement | null)?.blur()
    const s = spot(e), l = e.button === 0 && !e.shiftKey && !e.altKey ? hit(s.x, s.y) : null, grab = (e.target as HTMLElement).dataset.grip
    player.pause()
    e.preventDefault()
    const x0 = e.clientX, y0 = e.clientY
    let moved = false, move: (v: PointerEvent, dx: number, dy: number) => void
    const box = sel?.kind === 'layer' ? player.boxes.get(sel.id) : undefined
    if (grab && box && sel?.kind === 'layer') {
      const m = p.layers.find((x) => x.id === sel.id)!, key = has(m, 'scale') ? 'scale' : 'size', from = val(m, key, player.t) as number, far = Math.hypot(s.x - box.x, s.y - box.y) || 1
      move = (v) => { const q = spot(v); store.field(m.id, key, Math.max(0.05, +(from * Math.hypot(q.x - box.x, q.y - box.y) / far).toFixed(key === 'scale' ? 3 : 0)), player.t) }
    } else if (l) {
      store.select({ kind: 'layer', id: l.id })
      const [kx, ky] = has(l, 'x') ? ['x', 'y'] : ['dx', 'dy']
      if (!has(l, kx)) return
      const fx = val(l, kx, player.t) as number, fy = val(l, ky, player.t) as number, { W, H } = player.stage, b = player.boxes.get(l.id)!
      move = (v, dx, dy) => {
        let x = fx + ((dx * s.k) / W) * 100, y = fy + ((dy * s.k) / H) * 100; const on: typeof lines = {}
        if (v.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) y = fy; else x = fx }
        // Its middle likes the middle and the thirds of the frame.
        if (kx === 'x' && !v.altKey) for (const g of [100 / 3, 50, 200 / 3]) { const mx = (b.x / W) * 100 + x - fx, my = (b.y / H) * 100 + y - fy; if (Math.abs(mx - g) < 0.7) { x += g - mx; on.x = g } if (Math.abs(my - g) < 1) { y += g - my; on.y = g } }
        setLines(on)
        store.fields(l.id, { [kx]: +x.toFixed(2), [ky]: +y.toFixed(2) }, player.t)
      }
    } else {
      const v0 = held()
      if (!v0) return
      const pan = e.button === 2 || e.button === 1 || e.shiftKey, tilt = e.altKey && !pan
      move = (_v, dx, dy) => {
        const v = { ...v0 }
        if (tilt) { v.roll = v0.roll + dx * 0.15; v.fov = Math.min(100, Math.max(8, v0.fov + dy * 0.1)) }
        else if (pan) {
          const u = (2 * Math.tan((v0.fov * RAD) / 2) * v0.d) / player.stage.H, mx = -dx * s.k * u, my = -dy * s.k * u, c = Math.cos(v0.az), n = Math.sin(v0.az), flat = Math.cos(v0.pol)
          // High up the map slides under the hand; seen from the side, the camera rises and sinks.
          v.x += c * mx + (n * my) / Math.max(0.35, flat) * (flat > 0.25 ? 1 : 0); v.z += -n * mx + (c * my) / Math.max(0.35, flat) * (flat > 0.25 ? 1 : 0); if (flat <= 0.25) v.y -= my
        } else { v.az = v0.az - dx * 0.0055; v.pol = Math.min(3.12, Math.max(0.02, v0.pol - dy * 0.0055)) }
        hold(v)
      }
    }
    const go = (v: PointerEvent) => { const dx = v.clientX - x0, dy = v.clientY - y0; if (!moved && Math.hypot(dx, dy) < 4) return; moved = true; move(v, dx, dy) }
    const up = (v: PointerEvent) => {
      removeEventListener('pointermove', go); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); store.rest(); setLines({})
      if (moved || l || grab || e.button !== 0) return
      const q = spot(v), id = player.stage.pick(q.x, q.y, p)
      if (id === null) { store.select(null); return }
      const { W, H } = player.stage; store.about(id); setChip({ id, x: (q.x / W) * 100, y: (q.y / H) * 100 })
    }
    addEventListener('pointermove', go); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }

  // Zooming keeps what is under the pointer under the pointer.
  useEffect(() => {
    const el = frame.current!; let quiet = 0
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); player.pause()
      const v = held()
      if (!v) return
      const s = spot(e), g = player.stage.ground(s.x, s.y), f = Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0016), d = Math.min(620, Math.max(0.42, v.d * f)), k = d / v.d
      if (g && v.d > 6 && Math.hypot(g.x - v.x, g.z - v.z) < v.d * 1.5) { v.x += (g.x - v.x) * (1 - k); v.z += (g.z - v.z) * (1 - k) }
      v.d = d; hold(v); clearTimeout(quiet); quiet = window.setTimeout(() => store.rest(), 400)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  const w = chip && byId.get(chip.id), put = (l: Layer) => { store.edit((q) => ({ ...q, layers: [...q.layers, l] })); store.select({ kind: 'layer', id: l.id }); setChip(null) }
  const room = Math.max(1.5, Math.min(5, p.dur - player.t))
  return (
    <div className="view" ref={cell}>
      <div className="pane" ref={frame} data-hold={!!chip} onPointerDown={down} onContextMenu={(e) => e.preventDefault()} onDoubleClick={(e) => { const s = spot(e); if (hit(s.x, s.y)) return; const id = player.stage.pick(s.x, s.y, p); if (id !== null) { setChip(null); store.edit((q) => addShot(q, ground, { ...about(), id }, SHOTS[0], 'move', player.t, 6)) } }}>
        <canvas ref={flat} />
        <div className="mark" ref={mark} style={{ display: 'none' }}><i data-grip="1" /></div>
        {lines.x !== undefined && <span className="snap v" style={{ left: `${lines.x}%` }} />}{lines.y !== undefined && <span className="snap h" style={{ top: `${lines.y}%` }} />}
        {guides === 'thirds' && <div className="guides thirds" aria-hidden><i /><i /><i /><i /></div>}
        {guides === 'safe' && <div className={`guides safe${p.h > p.w ? ' tall' : ''}`} aria-hidden><i /><i /></div>}
        {chip && w && (
          <div className="chipbox" style={{ left: `${chip.x}%`, top: `${chip.y}%` }} data-low={chip.y > 62} data-far={chip.x > 70}>
            <b>{w.name}</b>
            <button type="button" onClick={() => { store.edit((q) => addShot(q, ground, { ...about(), id: w.id }, SHOTS[0], q.cam.length > 1 || player.t > 0.05 ? 'move' : 'cut', player.t, 6)); setChip(null) }}><Icon d={I.camera} size={14} />Fly there from here</button>
            <button type="button" onClick={() => put(layer('pin', player.t, room, { at: { id: w.id } }, { in: { k: 'draw', d: 0.8 } }))}><Icon d={I.world} size={14} />Callout</button>
            <button type="button" onClick={() => put(layer('card', player.t, room, { at: { id: w.id } }, { in: { k: 'draw', d: 1 } }))}><Icon d={I.layers} size={14} />Facts card</button>
            <button type="button" onClick={() => { store.show('worlds'); setChip(null) }}><Icon d={I.sun} size={14} />Change its look</button>
          </div>
        )}
      </div>
    </div>
  )
}
