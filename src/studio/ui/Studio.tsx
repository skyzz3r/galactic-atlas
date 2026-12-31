/**
 * The studio: a place to make pictures and films out of the map.
 *
 * It borrows the map's own engine while it is open and gives it back as it was. Loaded only when
 * asked for, so the map itself is none the heavier for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Galaxy } from '../../galaxy/scene.ts'
import { FRAMES, type Project } from '../model.ts'
import { memory } from '../export/sink.ts'
import { Player } from '../player.ts'
import * as recipes from '../recipes.ts'
import { start, TEMPLATES, type About, type Ground } from '../recipes.ts'
import { render, still, type News, type Order, type Still } from '../render.ts'
import { entries, fromLink, isLink, lastOf, load, remember, save } from '../shelf.ts'
import type { World } from '../stage.ts'
import { store, useOf, useProject } from '../store.ts'
import { Choose, DeskContext, I, Icon, NumBox, Tool, useAway, useDesk, usePhone, type Desk } from './controls.tsx'
import Export, { Snap } from './Export.tsx'
import Inspector, { copyLayer } from './Inspector.tsx'
import Library, { put, type Tab } from './Library.tsx'
import Timeline, { dropCam, HEAD } from './Timeline.tsx'
import Viewport, { setCam, type Guides } from './Viewport.tsx'
import './studio.css'

type Props = { galaxy: Galaxy; world: World; /** What the map was looking at. */ about: Partial<About>; onClose: () => void }

/** The project in the address, if there is one. It is taken out of there: from now on it is the visitor's own, kept like any other. */
async function sent(say: (t: string, bad?: boolean) => void): Promise<Project | null> {
  if (!isLink(location.hash)) return null
  try { return await fromLink(location.hash) } catch (e) { say((e as Error).message, true); return null }
}
const received = (p: Project, say: (t: string) => void) => { history.replaceState(history.state, '', '#studio'); store.open(p); store.touched = true; say(`“${p.name}” is open. This copy is yours to change.`) }

export default function Studio({ galaxy, world, about, onClose }: Props) {
  const [player, setPlayer] = useState<Player | null>(null), [note, setNote] = useState<{ t: string; bad?: boolean; n: number } | null>(null)
  const say = useCallback((t: string, bad = false) => setNote({ t, bad, n: performance.now() }), [])
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), note.bad ? 5200 : 3200); return () => clearTimeout(t) }, [note])
  const [a, set] = useState<About>({ id: about.id ?? world.planets.find((p) => p.name === 'Tatooine')!.id, to: world.planets.find((p) => p.name === 'Coruscant')!.id, route: about.route ?? 1, region: about.region ?? 'Outer Rim Territories' })

  const topic = about.id !== undefined ? `world ${about.id}` : about.route !== undefined ? `route ${about.route}` : about.region ?? ''
  useEffect(() => {
    let live = true, p: Player | null = null
    void (async () => {
      await galaxy.built
      if (!live) return
      p = new Player(galaxy, world)
      const g: Ground = groundOf(p, world)
      // Back to what was being made about this; the first time, a finished piece to begin with.
      const id = topic ? lastOf(topic) : (await entries())[0]?.id, was = id ? await load(id).catch(() => null) : null
      const k = about.route !== undefined ? 'lane' : about.region !== undefined ? 'region' : 'profile', gift = await sent(say)
      if (!live) return
      if (gift) received(gift, say)
      else { if (isLink(location.hash)) history.replaceState(history.state, '', '#studio'); store.open(was ?? start(TEMPLATES.find((t) => t.k === k)!, store.project, g, a)) }
      store.about(a.id)
      await p.stage.ready
      if (!live) return
      setPlayer(p)
      // For the browser console, as the map itself is there as `galaxy`. `film` makes a file without the dialog: for making many in a row.
      const own = p
      ;(globalThis as { studio?: object }).studio = { player: p, store, recipes, ground: g, still: (t: number, o: Partial<Still> = {}) => still(own, store.project, t, { as: 'png', w: store.project.w, h: store.project.h, what: 'all', ...o }), film: (o: Partial<Order> = {}, tell: (n: News) => void = () => {}) => { const q = store.project; return render(own, q, { as: 'h264', w: q.w, h: q.h, fps: q.fps, from: 0, to: q.dur, moments: 6, shutter: 0.5, what: 'all', rate: 20, sound: true, ...o }, memory('application/octet-stream'), 'frame', tell, new AbortController().signal) } }
    })()
    return () => { live = false; p?.dispose() }
    // Opened once; what it is about may change in here without starting over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [galaxy, world])

  const desk = useMemo<Desk | null>(() => player && { player, ground: groundOf(player, world), byId: new Map(world.planets.map((p) => [p.id, p])), say }, [player, world, say])
  return (
    <div className="studio" data-ready={!!desk} role="application" aria-label="Cinematic studio">
      {desk ? <DeskContext value={desk}><Room topic={topic} a={a} setAbout={(v) => set((x) => ({ ...x, ...v }))} onClose={onClose} /></DeskContext> : <p className="wait">Opening the studio</p>}
      {note && <p className="toast" key={note.n} data-bad={note.bad} role="alert">{note.t}</p>}
    </div>
  )
}
const groundOf = (p: Player, w: World): Ground => ({ planets: w.planets, lanes: w.lanes, regions: w.regions, core: p.stage.parts.meta.centre, radius: (id) => p.stage.parts.at.get(id)?.r ?? 0.33 })

const KEYS: [string, string][] = [['Space', 'Play or stop'], ['Left, Right', 'One frame back or on. With Shift, one second'], ['Home, End', 'To the start or the end'], ['K', 'Set a camera key here'], ['S', 'Split the selected layer here'], ['[ and ]', 'Start or end the selected layer here'], ['Ctrl D', 'Duplicate the selected layer'], ['Delete', 'Remove what is selected'], ['M', 'Put a marker here'], ['F', 'Hide the panels'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Alt while dragging', 'Place freely, without sticking'], ['Alt and drag the picture', 'Roll the camera, change its lens']]

function Room({ topic, a, setAbout, onClose }: { topic: string; a: About; setAbout: (v: Partial<About>) => void; onClose: () => void }) {
  const { player, say, byId } = useDesk(), p = useProject(), can = useOf(() => store.can), subject = useOf(() => store.subject), [tab, setTab] = useState<Tab>('start'), [zoom, setZoom] = useState(0), [auto, setAuto] = useState(true), [held, setHeld] = useState(false), [guides, setGuides] = useState<Guides>('none'), [full, setFull] = useState(false), [dialog, setDialog] = useState<'export' | 'snap' | 'help' | null>(null)
  const playing = useSyncExternalStore(player.onState, () => player.playing), here = useRef(a); here.current = a
  const about = useCallback(() => here.current, [])
  // On a phone the settings take the library's place, and come forward for whatever was just selected.
  const phone = usePhone(), sel = useOf(() => store.sel), page = useOf(() => store.tab), first = useRef(page), [tune, setTune] = useState(false), tuned = phone && tune
  useEffect(() => { if (sel || page !== first.current) setTune(true); first.current = page }, [sel, page])
  // Clicking a world in the picture makes it what the shots and templates are about.
  useEffect(() => { if (subject !== null && subject !== here.current.id) setAbout({ id: subject }) }, [subject, setAbout])

  // The first zoom shows the whole project.
  const line = useRef<HTMLDivElement>(null), wide = useCallback(() => setZoom(Math.min(400, Math.max(4, ((line.current?.clientWidth ?? 1200) - HEAD - 34) / Math.max(1, store.project.dur)))), [])
  useEffect(() => { wide() }, [wide, p.id])

  // Saved as you go.
  // A link opened while the studio is.
  useEffect(() => {
    const on = async () => {
      if (!isLink(location.hash)) return
      if (player.busy) return say('A video is being made. Open the link again when it is done.', true)
      const q = await sent(say)
      if (!q) return history.replaceState(history.state, '', '#studio')
      await put(); received(q, say); player.seek(0)
    }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [player, say])

  const face = useCallback(() => thumb(player), [player])
  useEffect(() => { if (!store.touched) return; const t = setTimeout(() => void save(p, face()).then(() => remember(topic, p.id)).catch(() => say('This browser would not save the project. Save it to a file under Projects.', true)), 900); return () => clearTimeout(t) }, [p, face, say, topic])
  useEffect(() => () => { if (store.touched) void save(store.project).then(() => remember(topic, store.project.id)).catch(() => {}) }, [topic])

  const key = useCallback(() => {
    const k = player.take
    if (!k || k.tunnel > 0 || k.streak > 0) return say('The camera is in hyperspace here. Move the playhead to before or after the jump.', true)
    setCam(player.free ?? k.pose, player.free ? player.stage.beside(player.free) : k.on, player.t, store.project.fps); player.free = null; setHeld(false); store.rest(); player.redraw()
  }, [player, say])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement, typing = el.matches?.('input:not([type="range"]), textarea, select, [contenteditable]'), k = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey
      if (cmd && k === 'z') { if (typing) return; e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); return }
      if (cmd && k === 'y') { e.preventDefault(); store.redo(); return }
      if (typing || dialog) return
      const s = store.sel, t = player.t, l = s?.kind === 'layer' ? store.project.layers.find((x) => x.id === s.id) : undefined
      const act = (): boolean => {
        if (cmd) { if (k === 'd') { copyLayer(); return true } return false }
        switch (e.key) {
          case ' ': player.toggle(); return true
          case 'ArrowLeft': case 'ArrowRight': { const by = e.key === 'ArrowLeft' ? -1 : 1; if (el.matches?.('input[type="range"]')) return false; player.step(e.shiftKey ? by * Math.round(store.project.fps) : by); return true }
          case 'Home': player.seek(0); return true
          case 'End': player.seek(store.project.dur); return true
          case 'Delete': case 'Backspace': if (s?.kind === 'cam') dropCam(s.i); else if (s) { store.edit((q) => ({ ...q, layers: q.layers.filter((x) => x.id !== s.id), sounds: q.sounds.filter((x) => x.id !== s.id) })); store.select(null) } return true
          case 'Escape': if (full) setFull(false); else store.select(null); return true
          case '[': if (l && t < l.end) store.layer(l.id, (x) => ({ ...x, start: t })); return true
          case ']': if (l && t > l.start) store.layer(l.id, (x) => ({ ...x, end: t })); return true
          case '?': setDialog('help'); return true
        }
        if (k === 'k') key()
        else if (k === 'f') setFull((v) => !v)
        else if (k === 'm') store.edit((q) => ({ ...q, marks: [...q.marks, { t, name: `Marker ${q.marks.length + 1}` }].sort((x, y) => x.t - y.t) }))
        else if (k === 's' && l && t > l.start + 0.05 && t < l.end - 0.05) store.edit((q) => { const i = q.layers.findIndex((x) => x.id === l.id), cut = t - l.start; return { ...q, layers: [...q.layers.slice(0, i), { ...l, end: t, out: { k: 'none', d: 0 } }, { ...l, id: Math.random().toString(36).slice(2, 10), start: t, in: { k: 'none', d: 0 }, p: Object.fromEntries(Object.entries(l.p).map(([n, v]) => [n, Array.isArray(v) && v[0]?.t !== undefined && 'v' in v[0] ? v.map((x: { t: number }) => ({ ...x, t: x.t - cut })) : v])) }, ...q.layers.slice(i + 1)] } })
        else return false
        return true
      }
      if (act()) { e.preventDefault(); e.stopPropagation() }
    }
    addEventListener('keydown', on)
    return () => removeEventListener('keydown', on)
  }, [player, key, full, dialog])

  return (
    <div className="room" style={{ '--tall': p.h / p.w } as React.CSSProperties} data-full={full} data-busy={dialog === 'export'}>
      <header className="headbar">
        <div className="brand"><b>Studio</b><input aria-label="Project name" value={p.name} onChange={(e) => store.edit((q) => ({ ...q, name: e.target.value }), 'name')} onBlur={() => store.rest()} /></div>
        <div className="set"><Tool d={I.undo} name="Undo" hint="Ctrl Z" disabled={!can.includes('u')} onClick={store.undo} /><Tool d={I.redo} name="Redo" hint="Ctrl Y" disabled={!can.includes('r')} onClick={store.redo} /></div>
        {!phone && <FrameMenu p={p} />}
        <span className="gap" />
        <div className="set"><Tool d={I.help} name="Keys" hint="?" onClick={() => setDialog('help')} /></div>
        <button type="button" className="btn" onClick={() => { player.pause(); setDialog('snap') }}><Icon d={I.shot} size={15} />Snapshot</button>
        <button type="button" className="btn primary" onClick={() => { player.pause(); setDialog('export') }}><Icon d={I.down} size={15} />Export video</button>
        <Tool d={I.close} name="Back to the map" onClick={onClose} />
      </header>
      <Library a={a} setAbout={setAbout} tab={tab} setTab={(t) => { setTab(t); setTune(false) }} tuned={tuned} onTune={phone ? () => setTune(true) : null} />
      <Viewport auto={auto} guides={guides} about={about} onHeld={setHeld} />
      {(!phone || tuned) && <Inspector frame={phone && <FrameMenu p={p} />} />}
      <footer className="bottom" ref={line}>
        <div className="transport">
          <div className="set"><Tool d={I.start} name="To the start" hint="Home" onClick={() => player.seek(0)} /><Tool d={I.prev} name="One frame back" hint="Left" onClick={() => player.step(-1)} /><button type="button" className="play" aria-label={playing ? 'Stop' : 'Play'} title={playing ? 'Stop (Space)' : 'Play (Space)'} onClick={player.toggle}><Icon d={playing ? I.pause : I.play} /></button><Tool d={I.next} name="One frame on" hint="Right" onClick={() => player.step(1)} /><Tool d={I.end} name="To the end" hint="End" onClick={() => player.seek(p.dur)} /></div>
          <Time />
          <LoopKey />
          <span className="gap" />
          <button type="button" className="btn slim" data-hot={held} onClick={key} title="Set a camera key here (K)"><Icon d={I.key} size={13} />Set camera key</button>
          <label className="check" title="Moving the camera in the picture sets a key at the playhead by itself"><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); if (e.target.checked && player.free) key() }} />Automatic</label>
          <span className="gap" />
          <span className="len">Length<NumBox label="Length of the project" min={0.5} max={3600} step={0.1} unit="s" value={p.dur} onChange={(dur) => store.edit((q) => ({ ...q, dur }), 'dur')} /></span>
          <Choose label="Guides" value={guides} of={[['none', 'No guides'], ['thirds', 'Thirds'], ['safe', 'Safe areas']]} onChange={(v) => setGuides(v as Guides)} />
          <Quality />
          <div className="set"><Tool d={I.full} name="Hide the panels" hint="F" on={full} onClick={() => setFull((v) => !v)} /></div>
          <input className="slide zoom" type="range" aria-label="Zoom of the timeline" title="Zoom (Ctrl and scroll)" min={Math.log(4)} max={Math.log(400)} step={0.01} value={Math.log(Math.max(4, zoom))} onChange={(e) => setZoom(Math.exp(+e.target.value))} onDoubleClick={wide} />
        </div>
        {zoom > 0 && <Timeline zoom={zoom} setZoom={setZoom} />}
      </footer>
      {dialog === 'export' && <Export onClose={() => setDialog(null)} />}
      {dialog === 'snap' && <Snap onClose={() => setDialog(null)} />}
      {dialog === 'help' && <Dialog title="Keys" onClose={() => setDialog(null)}><dl className="keys">{KEYS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Dialog>}
      <p className="sr" role="status">{subject !== null ? byId.get(subject)?.name : ''}</p>
    </div>
  )
}

export function Dialog({ title, onClose, children, busy, low }: { title: string; onClose: () => void; children: React.ReactNode; busy?: boolean; low?: boolean }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close() }, [])
  return <dialog ref={box} className={low ? 'dialog low' : 'dialog'} aria-label={title} onCancel={(e) => { e.preventDefault(); if (!busy) onClose() }} onKeyDown={(e) => e.stopPropagation()}><header><h2>{title}</h2><Tool d={I.close} name="Close" disabled={busy} onClick={onClose} /></header>{children}</dialog>
}

/** A small picture of the frame on the screen, for the list of projects. */
function thumb(player: Player): string | undefined {
  const c = player.stage.parts.canvas, { W, H } = player.stage, w = 160, h = Math.round((w * H) / W), v = document.createElement('canvas'), x = v.getContext('2d')
  if (!x || player.busy || player.playing || !player.take) return undefined
  v.width = w; v.height = h
  try { player.now(); x.drawImage(c, 0, 0, w, h); if (player.flat) x.drawImage(player.flat, 0, 0, w, h); return v.toDataURL('image/webp', 0.7) } catch { return undefined }
}

const tick = (t: number, fps: number) => { const f = Math.floor((t % 1) * fps + 1e-6), s = Math.floor(t + 1e-9); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(f).padStart(2, '0')}` }
function Time() {
  const { player } = useDesk(), box = useRef<HTMLElement>(null)
  useEffect(() => player.onFrame(() => { if (box.current) box.current.textContent = tick(player.t, store.project.fps) }), [player])
  const p = useProject()
  return <span className="time"><b ref={box} aria-label="Time" /><small>of {tick(p.dur, p.fps)}</small></span>
}
function LoopKey() {
  const { player } = useDesk(), [on, set] = useState(player.loop)
  return <Tool d={I.loop} name="Play over and over" on={on} onClick={() => { player.loop = !player.loop; set(player.loop) }} />
}
function Quality() {
  const { player } = useDesk(), [q, set] = useState(String(player.quality))
  return <Choose label="Preview quality" value={q} of={[['auto', 'Automatic quality'], ['1', 'Full quality'], ['0.5', 'Half quality']]} onChange={(v) => { player.quality = v === 'auto' ? 'auto' : (+v as 1 | 0.5); set(v); player.redraw() }} />
}
const RATES: [string, string][] = [['23.976', '23.976 fps'], ['24', '24 fps'], ['25', '25 fps'], ['29.97', '29.97 fps'], ['30', '30 fps'], ['50', '50 fps'], ['59.94', '59.94 fps'], ['60', '60 fps']]
function FrameMenu({ p }: { p: Project }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), now = FRAMES.find((f) => Math.abs(f.w / f.h - p.w / p.h) < 0.01)
  useAway(box, open, () => setOpen(false))
  const size = (w: number, h: number) => store.edit((q) => ({ ...q, w: Math.max(16, Math.round(w / 2) * 2), h: Math.max(16, Math.round(h / 2) * 2) }), 'size')
  return (
    <div className="framemenu" ref={box}>
      <button type="button" className="btn slim" aria-expanded={open} onClick={() => setOpen((v) => !v)}><i className="shape" style={{ aspectRatio: `${p.w} / ${p.h}` }} />{now?.label ?? 'Own shape'}<small>{p.w} by {p.h}</small></button>
      <Choose label="Frames a second" value={String(p.fps)} of={RATES} onChange={(v) => store.edit((q) => ({ ...q, fps: +v }))} />
      {open && <div className="pop frames">{FRAMES.map((f) => <button key={f.label} type="button" aria-pressed={f === now} onClick={() => { size(f.w, f.h); setOpen(false) }}><i className="shape" style={{ aspectRatio: `${f.w} / ${f.h}` }} /><b>{f.label}</b><small>{f.for}</small></button>)}<div className="own"><NumBox label="Width" min={16} max={8192} step={2} value={p.w} onChange={(w) => size(w, p.h)} />by<NumBox label="Height" min={16} max={8192} step={2} value={p.h} onChange={(h) => size(p.w, h)} /></div></div>}
    </div>
  )
}
