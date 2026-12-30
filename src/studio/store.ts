/**
 * The open project, every version of it before this one, and what is selected.
 *
 * A project is never changed in place: each edit makes a new one that shares what stayed the
 * same. Undo is then just going back, and whoever draws can tell what changed by identity.
 */
import { useSyncExternalStore } from 'react'
import { blank, keyed, isKeyed, type Anim, type Layer, type Project, type Sound } from './model.ts'

export type Pick = { kind: 'layer'; id: string } | { kind: 'cam'; i: number } | { kind: 'sound'; id: string } | null
type Tab = 'camera' | 'map' | 'light' | 'lens' | 'style' | 'worlds'

class Store {
  project: Project = blank()
  sel: Pick = null
  tab: Tab = 'camera'
  /** The world the panels talk about: the one last looked for or clicked. */
  subject: number | null = null
  private past: Project[] = []
  private next: Project[] = []
  private tag = ''
  private at = 0
  private heard = new Set<() => void>()
  /** Something about how the studio stands: selection, subject, tab. */
  private view = 0
  /** Has anything been done to it since it was opened? A template nobody touched is not worth keeping. */
  touched = false

  listen = (f: () => void) => { this.heard.add(f); return () => { this.heard.delete(f) } }
  private tell() { for (const f of this.heard) f() }

  /** One step of work. Edits in a row with the same `tag` (a slider being dragged) are undone as one. */
  edit(f: (p: Project) => Project, tag = '') {
    const p = f(this.project)
    if (p === this.project) return
    const now = performance.now()
    if (!tag || tag !== this.tag || now - this.at > 900) { this.past.push(this.project); if (this.past.length > 300) this.past.shift() }
    this.tag = tag; this.at = now; this.next = []; this.project = p; this.touched = true
    this.tell()
  }
  /** The next edit starts a step of its own, whatever its tag. */
  rest() { this.tag = '' }
  open(p: Project) { this.project = p; this.past = []; this.next = []; this.tag = ''; this.sel = null; this.touched = false; this.tell() }
  undo = () => { const p = this.past.pop(); if (!p) return; this.next.push(this.project); this.project = p; this.tag = ''; this.check(); this.tell() }
  redo = () => { const p = this.next.pop(); if (!p) return; this.past.push(this.project); this.project = p; this.tag = ''; this.check(); this.tell() }
  get can() { return `${this.past.length ? 'u' : ''}${this.next.length ? 'r' : ''}` }
  private check() { const s = this.sel, p = this.project; if ((s?.kind === 'layer' && !p.layers.some((l) => l.id === s.id)) || (s?.kind === 'sound' && !p.sounds.some((l) => l.id === s.id)) || (s?.kind === 'cam' && !p.cam[s.i])) this.sel = null }

  select(s: Pick) { const a = this.sel; if (a === s || (a && s && a.kind === s.kind && ('id' in a ? a.id === (s as { id: string }).id : a.i === (s as { i: number }).i))) return; this.sel = s; this.view++; this.tell() }
  show(tab: Tab) { this.tab = tab; this.sel = null; this.view++; this.tell() }
  about(id: number | null) { if (id === this.subject) return; this.subject = id; this.view++; this.tell() }

  layer(id: string, f: (l: Layer) => Layer, tag?: string) { this.edit((p) => ({ ...p, layers: p.layers.map((l) => (l.id === id ? f(l) : l)) }), tag) }
  sound(id: string, f: (s: Sound) => Sound, tag?: string) { this.edit((p) => ({ ...p, sounds: p.sounds.map((s) => (s.id === id ? f(s) : s)) }), tag) }
  /** Set a field of a layer. If it carries keys, or `key` says so, the value goes in as a key at `t` (project time). */
  field(id: string, k: string, v: unknown, t: number, key = false) { this.fields(id, { [k]: v }, t, key) }
  /** Several at once, as one step. */
  fields(id: string, vs: Record<string, unknown>, t: number, key = false) {
    this.layer(id, (l) => ({ ...l, p: { ...l.p, ...Object.fromEntries(Object.entries(vs).map(([k, v]) => [k, key || isKeyed(l.p[k]) ? keyed((l.p[k] ?? []) as Anim<unknown>, Math.max(0, t - l.start), v) : v])) } }), `${id}.${Object.keys(vs).join()}`)
  }
  scene(k: string, v: number, t: number, key = false) {
    this.edit((p) => ({ ...p, scene: { ...p.scene, [k]: key || isKeyed(p.scene[k]) ? keyed((p.scene[k] ?? []) as Anim<number>, t, v) : v } }), `scene.${k}`)
  }
}
export const store = new Store()

export const useProject = () => useSyncExternalStore(store.listen, () => store.project)
export const useOf = <T,>(f: () => T) => useSyncExternalStore(store.listen, f)
