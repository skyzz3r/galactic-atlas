/** Getting it out: a film in any of the usual formats, a single picture, or the data an editor can use. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { afterEffects, camera, follow, subtitles, table, tracked } from '../data.ts'
import { disk, folder, memory, type Sink } from '../export/sink.ts'
import { aac, able, FORMATS, goodRate, render, still, type Folder, type Format, type News, type Order, type Still } from '../render.ts'
import type { Project } from '../model.ts'
import { cast, start, swap, TEMPLATES } from '../recipes.ts'
import { store, useOf, useProject } from '../store.ts'
import { Bar, Choose, Flag, I, Icon, NumBox, RegionPick, Row, useDesk, WorldsPick } from './controls.tsx'
import { give, plain } from './Library.tsx'
import { Dialog } from './Studio.tsx'

const even = (v: number) => Math.max(16, Math.round(v / 2) * 2)
/** Sizes by their short side, as they are usually called. */
const SIZES: [string, number][] = [['720', 720], ['1080', 1080], ['1440', 1440], ['2160', 2160], ['4320', 4320]]
const sized = (w: number, h: number, short: number) => { const k = short / Math.min(w, h); return { w: even(w * k), h: even(h * k) } }
const BLUR = { none: ['Off', 1, 0], light: ['Light', 6, 180], film: ['Film', 14, 180], heavy: ['Long, silky', 28, 340] } as const
type Blur = keyof typeof BLUR
const span = (s: number) => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)
const weight = (mb: number) => (mb < 1000 ? `${Math.max(1, Math.round(mb))} MB` : `${(mb / 1000).toFixed(1)} GB`)
/** Megabytes a second of the formats that decide for themselves, at 1080p and 30 frames. */
const HEAVY: Partial<Record<Format, number>> = { prores: 22, prores4: 34, png: 95, wav: 0.19 }
type Picker = { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>; showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> }
const page = window as unknown as Picker
/** A name nothing in the folder has yet: a film made last week is not written over. */
async function vacant(dir: FileSystemDirectoryHandle, name: string, ext = '') {
  for (let i = 1; ; i++) { const n = `${name}${i > 1 ? `-${i}` : ''}${ext}`; try { await dir.getFileHandle(n) } catch (e) { if ((e as Error).name === 'NotFoundError') return n } }
}
/** Compositions that are about one world and nothing else: those a series can be made of. */
const SERIAL = TEMPLATES.filter((t) => t.needs.length === 1 && t.needs[0] === 'world')
const KEPT = 'studio-export'
type Kept = { as: Format; short: number; blur: Blur; what: Order['what']; loose: boolean }

export default function Export({ onClose }: { onClose: () => void }) {
  const { player, say, byId, ground } = useDesk(), p = useProject(), subject = useOf(() => store.subject)
  const [k, setK] = useState<Kept>(() => { const clear = store.project.style.back === 'clear', d: Kept = { as: clear ? 'prores4' : 'h264', short: 1080, blur: 'light', what: 'all', loose: false }; try { const was = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Kept | null; return was && was.as in FORMATS && was.blur in BLUR ? { ...was, as: clear && !FORMATS[was.as].clear ? 'prores4' : was.as } : d } catch { return d } })
  const set = (v: Partial<Kept>) => setK((x) => { const n = { ...x, ...v }; try { localStorage.setItem(KEPT, JSON.stringify(n)) } catch { /* only a convenience */ } return n })
  // One for each world: this project with another world put in, or a template made anew.
  const among = useMemo(() => cast(p).filter((id) => byId.has(id)), [p, byId]), [many, setMany] = useState(false), [worlds, setWorlds] = useState<number[]>([]), [by, setBy] = useState(among.length ? 'this' : 'profile'), [from, setFrom] = useState(among[0]), own = by === 'this'
  const made = (id: number): Project => (own ? (id === from ? p : swap(p, ground, from, id)) : start(TEMPLATES.find((t) => t.k === by)!, p, ground, { id, to: null, route: 1, region: byId.get(id)!.region }))
  // The rest of the dialog is about the first of them; they differ in nothing it asks about.
  const like = useMemo(() => (many && !own ? made(worlds[0] ?? ground.planets[0].id) : p), [many, by, p, ground, worlds[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  const [part, setPart] = useState<[number, number]>(player.part ?? [0, p.dur]), [rate, setRate] = useState<number | null>(null), [sound, setSound] = useState(true), [can, setCan] = useState<boolean | null>(null)
  const [news, setNews] = useState<News | null>(null), [doing, setDoing] = useState(''), [done, setDone] = useState<{ name: string; says: string; took: number } | null>(null), stop = useRef<AbortController | null>(null)
  const [hush, setHush] = useState(false)
  useEffect(() => { void aac().then((b) => setHush(!b)) }, [])
  // Without AAC the sound of an MP4 goes in as it is, which takes a MOV.
  const raw = hush && sound && like.sounds.length > 0 && (k.as === 'h264' || k.as === 'hevc')
  const size = sized(p.w, p.h, k.short), f = raw ? { ...FORMATS[k.as], ext: 'mov', mime: 'video/quicktime' } : FORMATS[k.as], coded = k.as === 'h264' || k.as === 'hevc' || k.as === 'webm', mbps = rate ?? goodRate(size.w, size.h, p.fps, k.as), span_: [number, number] = many && !own ? [0, like.dur] : part, len = Math.max(0, span_[1] - span_[0]), count = many ? worlds.length : 1, clear = like.style.back === 'clear' || k.what === 'flat', still_ = k.as === 'wav'
  const order: Order = { as: k.as, ...size, fps: p.fps, from: span_[0], to: span_[1], moments: BLUR[k.blur][1], shutter: BLUR[k.blur][2] / 360, what: k.what, rate: mbps, sound: sound && like.sounds.length > 0 }
  useEffect(() => { let live = true; setCan(null); if (!coded) { setCan(true); return } void able({ as: k.as, ...size, fps: p.fps, rate: mbps }).then((c) => { if (live) setCan(!!c) }); return () => { live = false } }, [k.as, size.w, size.h, p.fps, coded, mbps]) // eslint-disable-line react-hooks/exhaustive-deps
  const mb = coded ? (mbps * len) / 8 + (order.sound ? len * 0.032 : 0) : (HEAVY[k.as] ?? 0) * len * (still_ ? 1 : ((size.w * size.h) / 2073600) * (p.fps / 30)), named = (q: Project) => `${plain(q.name)}${k.what === 'flat' ? '-graphics' : k.what === 'scene' ? '-scene' : ''}`, name = named(p)

  const go = async () => {
    let to: Sink | Folder, saved = true
    try {
      if (k.as === 'png' && k.loose && page.showDirectoryPicker) to = await folder(await page.showDirectoryPicker({ mode: 'readwrite', id: 'studio' }))
      else if (page.showSaveFilePicker) to = await disk(await page.showSaveFilePicker({ suggestedName: `${name}.${f.ext}`, id: 'studio', types: [{ description: f.label, accept: { [f.mime]: [`.${f.ext}`] } }] }))
      else { to = memory(f.mime); saved = false }
    } catch (e) { if ((e as Error).name !== 'AbortError') say('That place cannot be written to. Choose another folder.', true); return }
    const began = performance.now(); stop.current = new AbortController(); setDone(null); setDoing(''); setNews({ done: 0, of: Math.max(1, Math.round(len * p.fps)), left: null, fps: 0 })
    try {
      const blob = await render(player, store.project, order, to, name, setNews, stop.current.signal)
      if (blob) give(blob, `${name}.${f.ext}`)
      setDone({ name: `${name}.${f.ext}`, says: saved && !blob ? 'is saved' : 'is in your downloads', took: (performance.now() - began) / 1000 })
    } catch (e) { if ((e as Error).name === 'AbortError') say('Export stopped. No file was kept.'); else { console.error(e); say(`The export did not work: ${(e as Error).message}`, true) } } finally { setNews(null); stop.current = null }
  }
  const goMany = async () => {
    let dir: FileSystemDirectoryHandle | null = null
    try { dir = (await page.showDirectoryPicker?.({ mode: 'readwrite', id: 'studio' })) ?? null } catch (e) { if ((e as Error).name !== 'AbortError') say('That place cannot be written to. Choose another folder.', true); return }
    const began = performance.now(), each = Math.max(1, Math.round(len * p.fps)), all = each * worlds.length, signal = (stop.current = new AbortController()).signal, missed: string[] = []
    let saved = 0
    setDone(null); setNews({ done: 0, of: all, left: null, fps: 0 })
    for (const [i, id] of worlds.entries()) {
      const w = byId.get(id)!.name
      let undo: (() => Promise<void>) | null = null
      setDoing(`${w}, ${i + 1} of ${worlds.length}`)
      try {
        const q = made(id), n = named(q)
        let to: Sink | Folder
        if (!dir) to = memory(f.mime)
        else if (k.as === 'png' && k.loose) { const d = await vacant(dir, n); to = await folder(await dir.getDirectoryHandle(d, { create: true })); undo = () => dir.removeEntry(d, { recursive: true }) }
        else { const file = await vacant(dir, n, `.${f.ext}`), h = await dir.getFileHandle(file, { create: true }); undo = () => dir.removeEntry(file); to = await disk(h) }
        // Nothing of the film before may be left in the engine.
        player.stage.forget()
        const blob = await render(player, q, order, to, n, (x) => { const at = i * each + x.done, s = (performance.now() - began) / 1000; setNews({ done: at, of: all, fps: x.fps, left: at > 5 ? ((all - at) * s) / at : null }) }, signal)
        if (blob) give(blob, `${n}.${f.ext}`)
        saved++
      } catch (e) {
        await undo?.().catch(() => {})
        if (signal.aborted) break
        console.error(e); missed.push(w)
      }
    }
    player.stage.forget(); void player.stocked(store.project).then(() => player.redraw())
    setNews(null); stop.current = null
    if (signal.aborted) say(saved ? `Stopped. ${saved} of ${worlds.length} are finished and kept.` : 'Export stopped. No file was kept.')
    else if (missed.length) say(`Not made: ${missed.slice(0, 6).join(', ')}${missed.length > 6 ? ` and ${missed.length - 6} more` : ''}.`, true)
    if (saved) setDone({ name: saved === 1 ? '1 video' : `${saved} videos`, says: `${saved === 1 ? 'is' : 'are'} in ${dir ? `the folder “${dir.name}”` : 'your downloads'}`, took: (performance.now() - began) / 1000 })
  }
  // What was said of the last film is not true of the next.
  useEffect(() => { setDone(null) }, [k, many, by, from, worlds, part])
  // Closing the tab now would throw the work away.
  useEffect(() => { if (!news) return; const ask = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', ask); return () => removeEventListener('beforeunload', ask) }, [news])
  useEffect(() => () => stop.current?.abort(), [])

  const ids = useMemo(() => tracked(p, subject), [p, subject]), text = (s: string, n: string, type = 'text/plain') => give(new Blob([s], { type }), n)
  const paths = () => { const r = follow(player.stage, p, ids, size.w, p.fps, part[0], part[1]); player.redraw(); return r }

  if (news) return (
    <Dialog title={doing || 'Making your video'} onClose={() => {}} busy low>
      <div className="making">
        <div className="gauge" role="progressbar" aria-valuemin={0} aria-valuemax={news.of} aria-valuenow={news.done}><i style={{ width: `${(news.done / news.of) * 100}%` }} /></div>
        <p><b>{Math.floor((news.done / news.of) * 100)}%</b> Frame {news.done} of {news.of}{news.fps > 0 && `, ${news.fps < 10 ? news.fps.toFixed(1) : Math.round(news.fps)} a second`}{news.left !== null && `. About ${span(news.left)} left`}</p>
        <p className="note">You can use other tabs meanwhile. Keep this one open.</p>
        <div className="acts"><button type="button" className="btn" onClick={() => stop.current?.abort()}>Stop</button></div>
      </div>
    </Dialog>
  )
  return (
    <Dialog title="Export video" onClose={onClose}>
      <div className="exportbox">
        <section className="formats" role="radiogroup" aria-label="Format">{(Object.entries(FORMATS) as [Format, (typeof FORMATS)[Format]][]).map(([x, v]) => <button key={x} type="button" role="radio" aria-checked={k.as === x} onClick={() => { set({ as: x }); setRate(null) }}><b>{v.label}</b><small>{v.tip}</small></button>)}</section>
        <section className="group">
          <Row label="Make"><Bar label="How many" value={many ? 'many' : 'one'} of={[['one', 'This video'], ['many', 'One for each world']]} onChange={(v) => setMany(v === 'many')} /></Row>
          {many && <div className="series">
            <Row label="Out of"><Choose label="What to make them out of" value={by} of={[...(among.length ? [['this', 'This project, as you made it'] as [string, string]] : []), ...SERIAL.map((t): [string, string] => [t.k, `Template: ${t.label}`])]} onChange={setBy} /></Row>
            {own && among.length > 1 && <Row label="In place of"><Choose label="The world to be replaced" value={String(from)} of={among.map((id) => [String(id), byId.get(id)!.name])} onChange={(v) => setFrom(+v)} /></Row>}
            <Row label="Worlds" block><WorldsPick label="Add a world to the series" value={worlds} onChange={(v) => setWorlds([...new Set(v)])} /></Row>
            <Row label="Or all of"><RegionPick label="Add every world of a region" none="A whole region" value={null} onChange={(r) => { if (r) setWorlds((x) => [...new Set([...x, ...ground.planets.filter((w) => w.region === r).sort((a, b) => b.n - a.n).map((w) => w.id)])]) }} />{worlds.length > 1 && <button type="button" className="btn slim" onClick={() => setWorlds([])}>Clear</button>}</Row>
            {own && among.length > 0 && <p className="note">{byId.get(from)!.name} is replaced everywhere: camera, callouts, facts, and its name in your titles. Watch one before you make fifty.</p>}
          </div>}
          {!still_ && <>
            <Row label="Size"><Choose label="Size" value={String(k.short)} of={SIZES.map(([l, s]) => { const z = sized(p.w, p.h, s); return [l, `${z.w} by ${z.h}`] })} onChange={(v) => { set({ short: +v }); setRate(null) }} /></Row>
            <Row label="Motion blur" tip="Several moments are added up for each frame. Slower to make, much smoother to look at."><Bar label="Motion blur" value={k.blur} of={Object.entries(BLUR).map(([x, v]) => [x, v[0]])} onChange={(v) => set({ blur: v as Blur })} /></Row>
            <Row label="What is in it"><Choose label="What is in it" value={k.what} of={[['all', 'Everything'], ['scene', 'The scene, without text and graphics'], ['flat', 'Only text and graphics']]} onChange={(v) => set({ what: v as Order['what'] })} /></Row>
            {coded && <Row label="Data rate" onReset={() => setRate(null)}><NumBox label="Megabits a second" min={1} max={400} step={0.5} unit="Mbit/s" value={mbps} onChange={setRate} /></Row>}
            {k.as === 'png' && !!page.showDirectoryPicker && <Row label="Into a folder" tip="Otherwise all pictures come in one .zip"><Flag label="Into a folder" value={k.loose} onChange={(loose) => set({ loose })} /></Row>}
          </>}
          {(!many || own) && <Row label="From, to"><NumBox label="From" min={0} max={p.dur} step={0.01} unit="s" value={part[0]} onChange={(v) => setPart(([, b]) => [Math.min(v, b - 0.04), b])} /><NumBox label="To" min={0} max={p.dur} step={0.01} unit="s" value={part[1]} onChange={(v) => setPart(([a]) => [a, Math.max(v, a + 0.04)])} /></Row>}
          {like.sounds.length > 0 && !still_ && k.as !== 'png' && <Row label="Sound"><Flag label="Sound" value={sound} onChange={setSound} /></Row>}
          {clear && !f.clear && !still_ && <p className="note bad">{f.label} cannot be see-through: the background will be black. Use ProRes 4444, PNG or WebM to keep it.</p>}
          {raw && can !== false && <p className="note">This browser cannot make the sound an MP4 needs (AAC), so you get a MOV with uncompressed sound. Editors and YouTube take it. For an MP4, use Chrome or Edge.</p>}
          {can === false && <p className="note bad">This browser cannot make {f.label} at this size. Try a smaller size, or ProRes, which always works.</p>}
          {coded && Math.min(size.w, size.h) > 2160 && can && <p className="note">Few players can show a video this large.</p>}
        </section>
        {!many && <section className="group extra"><h3>For your editor</h3><div className="list two">
          <button type="button" disabled={!ids.length} title="To paste on a layer in After Effects: it then follows the world" onClick={() => { for (const o of paths()) text(afterEffects(o, size.w, size.h, p.fps), `${plain(p.name)}-${plain(o.name)}-position.txt`) }}>World positions, After Effects</button>
          <button type="button" disabled={!ids.length} title="Where each world is in every frame" onClick={() => text(table(paths(), p.fps, part[0]), `${plain(p.name)}-positions.csv`, 'text/csv')}>World positions, table</button>
          <button type="button" title="Place, direction and lens for every frame" onClick={() => { text(camera(player.stage, p, p.fps, part[0], part[1]), `${plain(p.name)}-camera.json`, 'application/json'); player.redraw() }}>Camera, frame by frame</button>
          <button type="button" title="Every title and callout with its times" onClick={() => { const s = subtitles(p, part[0], part[1], (id) => byId.get(id)?.name); if (s) text(s, `${plain(p.name)}.srt`); else say('There are no titles in this part.', true) }}>Titles as subtitles</button>
        </div></section>}
      </div>
      <footer>
        <p>{done ? <><b>{done.name}</b> {done.says}. It took {span(done.took)}.</> : many ? count ? <>{count === 1 ? '1 video' : `${count} videos`} of {span(len)}, about {weight(mb * count)}</> : 'Choose the worlds first' : <>{span(len)}{!still_ && `, ${Math.round(len * p.fps)} frames`}, about {weight(mb)}</>}</p>
        <button type="button" className="btn primary" disabled={can === false || len <= 0 || !count} onClick={() => void (many ? goMany() : go())}><Icon d={I.down} size={15} />{many && count > 1 ? `Export all ${count}` : done ? 'Export again' : 'Export'}</button>
      </footer>
    </Dialog>
  )
}

/** One frame, as a picture. */
export function Snap({ onClose }: { onClose: () => void }) {
  const { player, say } = useDesk(), p = useProject(), [o, set] = useState<{ as: Still['as']; short: number; what: Still['what'] }>({ as: 'png', short: 2160, what: 'all' }), [busy, setBusy] = useState(false), size = sized(p.w, p.h, o.short)
  const make = async (copy: boolean) => {
    setBusy(true)
    try {
      const shot = still(player, p, player.t, { ...o, ...(copy ? { as: 'png' as const } : {}), ...size })
      if (copy) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot })]); say('The picture is on the clipboard.') } else { give(await shot, `${plain(p.name)}-${player.t.toFixed(2).replace('.', '_')}s.${o.as === 'jpeg' ? 'jpg' : o.as}`); say('The picture is in your downloads.') }
      onClose()
    } catch (e) { console.error(e); say(`That did not work: ${(e as Error).message}`, true); setBusy(false) }
  }
  return (
    <Dialog title="Snapshot of this frame" onClose={onClose} busy={busy}>
      <section className="group">
        <Row label="Size"><Choose label="Size" value={String(o.short)} of={SIZES.map(([l, s]) => { const z = sized(p.w, p.h, s); return [l, `${z.w} by ${z.h}`] })} onChange={(v) => set({ ...o, short: +v })} /></Row>
        <Row label="File"><Bar label="Kind of file" value={o.as} of={[['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']]} onChange={(v) => set({ ...o, as: v as Still['as'] })} /></Row>
        <Row label="What is in it"><Choose label="What is in it" value={o.what} of={[['all', 'Everything'], ['scene', 'The scene, without text and graphics'], ['flat', 'Only text and graphics']]} onChange={(v) => set({ ...o, what: v as Still['what'] })} /></Row>
        {p.style.back === 'clear' && o.as === 'jpeg' && <p className="note bad">JPG cannot be see-through. Use PNG or WebP to keep it.</p>}
      </section>
      <footer><button type="button" className="btn" disabled={busy} onClick={() => void make(true)}><Icon d={I.copy} size={15} />Copy</button><button type="button" className="btn primary" disabled={busy} onClick={() => void make(false)}><Icon d={I.shot} size={15} />{busy ? 'One moment' : 'Save picture'}</button></footer>
    </Dialog>
  )
}
