/** What can be put into a project: whole compositions, camera shots, layers, looks, sounds; and the projects themselves. */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { shortName } from '../../regions.ts'
import { blank, layer, LAYERS, uid, type Layer, type LayerType, type Project } from '../model.ts'
import { AMOUNTS, addShot, amount, home, JOINS, LOOKS, SHOTS, start, TEMPLATES, wear, type About, type Join } from '../recipes.ts'
import { assetsOf, entries, keep, load, pack, remove, save, toLink, unpack, type Entry } from '../shelf.ts'
import { store, useOf, useProject } from '../store.ts'
import { I, Icon, NumBox, RegionPick, RoutePick, Row, Tool, useDesk, WorldPick } from './controls.tsx'

const TABS = [['start', 'Start', I.film], ['shots', 'Shots', I.camera], ['add', 'Add', I.plus], ['looks', 'Looks', I.sun], ['sound', 'Sound', I.wave], ['files', 'Projects', I.folder]] as const
type Tab = (typeof TABS)[number][0]
/** A still from the studio's own pictures (scripts/studio-stills.mjs): a strip of moments that runs while pointed at. */
const Still = ({ of }: { of: string }) => <span className="still" style={{ '--pic': `url(${import.meta.env.BASE_URL}img/studio/${of}.webp)` } as CSSProperties} aria-hidden />

/** What a new layer starts out as, given what the studio is looking at. */
function fresh(type: LayerType, a: About, t: number, dur: number): Layer {
  const len = Math.max(1.5, Math.min(type === 'hud' || type === 'labels' || type === 'marks' ? 1e9 : 5, dur - t)), at = a.id === null ? null : { id: a.id }
  const p: Partial<Record<LayerType, Record<string, unknown>>> = { pin: { at }, card: { at }, measure: { a: { id: a.to ?? a.id }, b: at }, path: { route: a.route }, region: { region: a.region }, labels: {} }
  const ways: Partial<Record<LayerType, Layer['in']>> = { text: { k: 'rise', d: 0.7 }, pin: { k: 'draw', d: 0.8 }, card: { k: 'draw', d: 1 }, hud: { k: 'draw', d: 1.2 }, path: { k: 'draw', d: 2 }, region: { k: 'draw', d: 1.4 }, measure: { k: 'draw', d: 1.2 }, event: { k: 'none', d: 0 }, shape: { k: 'draw', d: 0.8 } }
  return layer(type, t, type === 'crawl' ? Math.max(len, 20) : type === 'event' ? Math.max(len, 8) : len, p[type] ?? {}, { ...(ways[type] ? { in: ways[type]! } : {}), ...(type === 'event' ? { out: { k: 'none', d: 0 } } : {}) })
}

/** `tuned`: on a phone, where one place has to do for both, whether the settings are in front of the library. */
export default function Library({ a, setAbout, tab, setTab, tuned, onTune }: { a: About; setAbout: (v: Partial<About>) => void; tab: Tab; setTab: (t: Tab) => void; tuned: boolean; onTune: (() => void) | null }) {
  const { player, ground, byId, say } = useDesk(), p = useProject(), [join, setJoin] = useState<Join>('move'), [len, setLen] = useState<number | null>(null)
  const insert = (l: Layer) => { store.edit((q) => ({ ...q, layers: [...q.layers, l], dur: Math.max(q.dur, l.end) })); store.select({ kind: 'layer', id: l.id }) }
  const needs = (n: readonly string[]) => (n.includes('world') && a.id === null ? 'Pick a world first.' : n.includes('to') && a.to === null ? 'Pick a second world first.' : null)
  const use = (k: string) => { const t = TEMPLATES.find((x) => x.k === k)!, no = needs(t.needs); if (no) return say(no, true); store.edit((q) => ({ ...start(t, q, ground, a), id: q.id })); store.select(null); player.seek(0); player.play() }
  const shoot = (k: string) => {
    const s = SHOTS.find((x) => x.k === k)!, no = s.for === 'world' ? needs(['world']) : null
    if (no) return say(no, true)
    const q = store.project, last = q.cam[q.cam.length - 1].t, t = q.cam.length === 1 ? 0 : player.t > 0.05 && player.t < q.dur - 0.05 ? player.t : last
    store.edit((x) => addShot(x, ground, a, s, join, t, len ?? s.len)); player.seek(t); player.play()
  }
  return (
    <aside className="panel library" aria-label="Library">
      <nav className="rail" role="tablist" aria-orientation="vertical">{TABS.map(([k, label, d]) => <button key={k} type="button" role="tab" aria-selected={!tuned && tab === k} onClick={() => setTab(k)}><Icon d={d} /><span>{label}</span></button>)}{onTune && <button type="button" role="tab" aria-selected={tuned} onClick={onTune}><Icon d={I.tune} /><span>Settings</span></button>}</nav>
      <div className="scroll" hidden={tuned}>
        {tab !== 'files' && tab !== 'sound' && tab !== 'looks' && (
          <section className="group about">
            <Row label="World"><WorldPick label="The world this is about" value={a.id} onPick={(id) => setAbout({ id })} /></Row>
            {(tab === 'start' || tab === 'add') && <Row label="Second world"><WorldPick clear label="A second world" hold="For journeys" value={a.to} onPick={(to) => setAbout({ to })} /></Row>}
            <Row label="Route"><RoutePick label="Trade route" value={a.route} onChange={(route) => setAbout({ route })} /></Row>
            <Row label="Region"><RegionPick label="Region" value={a.region} onChange={(region) => setAbout({ region: region! })} /></Row>
          </section>
        )}
        {tab === 'start' && <><p className="note">Each makes a finished video you can take apart. It replaces what is on the timeline; undo brings that back.</p><div className="cards">{TEMPLATES.map((t) => <button key={t.k} type="button" className="card" title={t.tip} onClick={() => use(t.k)}><Still of={`t-${t.k}`} /><b>{t.label}</b><small>{t.tip}</small></button>)}</div></>}
        {tab === 'shots' && (
          <>
            <section className="group"><Row label="Get there by"><select aria-label="How to get to the shot" value={join} onChange={(e) => setJoin(e.target.value as Join)}>{Object.entries(JOINS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Row><Row label="Lasts"><NumBox label="Length of the shot" min={0.5} max={120} step={0.1} unit="s" value={len ?? 6} onChange={setLen} />{len !== null && <button type="button" className="btn" onClick={() => setLen(null)}>Usual</button>}</Row></section>
            {([['world', 'Of the world'], ['map', 'Of the galaxy'], ['route', 'Of the route'], ['region', 'Of the region']] as const).map(([f, l]) => <section key={f} className="group"><h3>{l}</h3><div className="cards small">{SHOTS.filter((s) => s.for === f).map((s) => <button key={s.k} type="button" className="card" title={s.tip} onClick={() => shoot(s.k)}><Still of={`s-${s.k}`} /><b>{s.label}</b></button>)}</div></section>)}
          </>
        )}
        {tab === 'add' && [...new Set(Object.values(LAYERS).map((x) => x.group))].map((g) => <section key={g} className="group"><h3>{g}</h3><div className="list">{(Object.entries(LAYERS) as [LayerType, (typeof LAYERS)[LayerType]][]).filter(([, x]) => x.group === g).map(([k, x]) => <button key={k} type="button" onClick={() => insert(fresh(k, a, player.t >= p.dur - 0.1 ? 0 : player.t, p.dur))}><Icon d={I.plus} size={13} />{x.label}</button>)}</div></section>)}
        {tab === 'looks' && (
          <>
            <section className="group"><h3>How much of the map</h3><div className="list two">{AMOUNTS.map((x) => <button key={x.k} type="button" title={x.tip} onClick={() => store.edit((q) => amount(q, x.k))}>{x.label}</button>)}</div></section>
            <section className="group"><h3>Colour and lens</h3><div className="cards small">{LOOKS.map((l) => <button key={l.k} type="button" className="card" onClick={() => store.edit((q) => wear(q, l))}><Still of={`l-${l.k}`} /><b>{l.label}</b></button>)}</div></section>
          </>
        )}
        {tab === 'sound' && <Sounds />}
        {tab === 'files' && <Files />}
      </div>
      <p className="sr" role="status">{byId.get(a.id ?? -1)?.name}, {shortName(a.region)}</p>
    </aside>
  )
}

function Sounds() {
  const { player, say } = useDesk(), p = useProject(), file = useRef<HTMLInputElement>(null)
  const add = async (f: File) => {
    const src = await keep(f), buf = await player.sound(src)
    if (!buf) return say('That sound could not be read. WAV, MP3, M4A and OGG work.', true)
    const at = player.t >= store.project.dur - 0.1 ? 0 : player.t, id = uid()
    store.edit((q) => ({ ...q, dur: Math.max(q.dur, Math.min(at + buf.duration, 3600)), sounds: [...q.sounds, { id, name: f.name.replace(/\.\w+$/, ''), src, start: at, end: at + buf.duration, from: 0, gain: 1, fadeIn: 0, fadeOut: 0 }] }))
    store.select({ kind: 'sound', id })
  }
  return (
    <>
      <p className="note">Bring your voice-over or music, and time the picture to it. It plays in step with the preview and goes into the export.</p>
      <div className="acts"><button type="button" className="btn primary" onClick={() => file.current?.click()}><Icon d={I.plus} size={14} />Add a sound file</button></div>
      <input ref={file} type="file" accept="audio/*,video/mp4,video/quicktime" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void add(f); e.target.value = '' }} />
      <div className="list">{p.sounds.map((s) => <button key={s.id} type="button" onClick={() => store.select({ kind: 'sound', id: s.id })}><Icon d={I.wave} size={13} />{s.name}</button>)}</div>
    </>
  )
}

/** Keep what is open, if it was worked on. */
export const put = async () => { if (store.touched) await save(store.project) }
function Files() {
  const { player, say } = useDesk(), p = useProject(), now = useOf(() => store.project.id), [all, setAll] = useState<Entry[] | null>(null), file = useRef<HTMLInputElement>(null)
  const again = () => void entries().then(setAll)
  useEffect(again, [now])
  const open = (q: Project) => { store.open(q); player.seek(0) }
  const share = async () => {
    const q = store.project, link = location.origin + location.pathname + (await toLink(q)), own = assetsOf(q).length ? ' Your own sounds, pictures and fonts are not in it; send the project as a file for those.' : link.length > 2000 ? ` It is ${link.length.toLocaleString('en-US')} characters long, which some chats cut off. A file is safer there.` : ''
    try { await navigator.clipboard.writeText(link); say(`Link copied. Whoever opens it gets their own copy of this project.${own}`) } catch { prompt('Copy this link', link) }
  }
  return (
    <>
      <section className="group">
        <Row label="Name" block><input className="type" aria-label="Project name" value={p.name} onChange={(e) => store.edit((q) => ({ ...q, name: e.target.value }), 'name')} onBlur={() => { store.rest(); setTimeout(again, 1200) }} /></Row>
        <div className="list two">
          <button type="button" onClick={async () => { await put(); open({ ...blank(), w: p.w, h: p.h, fps: p.fps, cam: [{ t: 0, pose: home(p), on: null }] }) }}><Icon d={I.plus} size={13} />New project</button>
          <button type="button" onClick={async () => { await put(); open({ ...store.project, id: uid(), name: `${p.name} copy` }) }}><Icon d={I.copy} size={13} />Duplicate</button>
          <button type="button" onClick={async () => { const b = await pack(store.project); give(b, `${plain(p.name)}.atlas.json`) }}><Icon d={I.down} size={13} />Save to a file</button>
          <button type="button" onClick={() => file.current?.click()}><Icon d={I.folder} size={13} />Open a file</button>
        </div>
        <button type="button" className="btn share" onClick={() => void share()}><Icon d={I.link} size={15} />Copy a link to this project</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await put(); open(await unpack(f)) } catch (x) { say((x as Error).message, true) } }} />
        <p className="note">Projects are saved in this browser as you work. A link holds the whole project, so anyone can open it and swap in their own worlds. A file also takes your sounds and pictures along.</p>
      </section>
      <section className="group"><h3>In this browser</h3>
        <div className="files">{all?.map((e) => (
          <div key={e.id} className="file" data-on={e.id === now}>
            <button type="button" onClick={async () => { if (e.id === now) return; await put(); const q = await load(e.id).catch(() => null); if (q) open(q); else say('That project could not be opened.', true) }}>{e.thumb ? <img src={e.thumb} alt="" /> : <span className="still" />}<b>{e.name}</b><small>{Math.round(e.dur)} s, {e.w} by {e.h}</small></button>
            {e.id !== now && <Tool d={I.bin} name={`Delete ${e.name}`} onClick={() => { if (confirm(`Delete the project “${e.name}”? This cannot be undone.`)) void remove(e.id).then(again) }} />}
          </div>
        ))}{all && !all.length && <p className="note">Nothing saved yet.</p>}</div>
      </section>
    </>
  )
}

/** Hand the visitor a file. */
export function give(b: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }
/** A name that every system takes as a file name. */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'galactic-atlas'
export type { Tab }
