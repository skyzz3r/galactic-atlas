import { useEffect, useRef, useState } from 'react'
import { EDITABLE, type Planet } from '../types.ts'
import { REGION_ORDER } from '../regions.ts'
import { Frame } from './frame.tsx'
import { addPlanet, editCount, exportMerged, exportPatch, importPatch, isEdited, nextId, removePlanet, restorePlanet, setOverride } from '../data/edits.ts'

type Props = {
  base: Planet[]
  planet: Planet | null
  onClose: () => void
  onPick: (p: Planet | null) => void
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Revoking immediately cancels the download in Firefox; one tick is enough.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Direct editing of the linked dataset.
 *
 * The form is generated from EDITABLE in types.ts, so adding a field to the
 * schema adds it here — the point of the panel is that the dataset stays easy to
 * extend, and a hand-written form would be the thing that stops being true first.
 *
 * Edits are held locally until Apply so a half-typed number never repaints the
 * galaxy, and every write goes through the patch layer (see data/edits.ts) —
 * public/data/planets.json is never mutated, so `npm run build-data` stays safe
 * to re-run.
 */
export default function EditorPanel({ base, planet, onClose, onPick }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft({})
    setMsg(null)
  }, [planet?.id])

  const value = (k: string) => {
    if (k in draft) return draft[k]
    const v = planet ? (planet as unknown as Record<string, unknown>)[k] : ''
    return v === null || v === undefined ? '' : String(v)
  }

  const dirty = Object.keys(draft).filter((k) => {
    const cur = planet ? (planet as unknown as Record<string, unknown>)[k] : ''
    return draft[k] !== (cur === null || cur === undefined ? '' : String(cur))
  })

  const apply = () => {
    if (!planet || !dirty.length) return
    const patch: Record<string, unknown> = {}
    for (const k of dirty) {
      const spec = EDITABLE.find((f) => f.key === k)!
      const raw = draft[k]
      // An emptied number is "unknown", not zero — the survey uses null for
      // fields nobody has measured, and writing 0 would claim a fact.
      patch[k] =
        spec.type === 'number' ? (raw.trim() === '' ? null : Number(raw))
        : raw
    }
    setOverride(planet.id, patch as Partial<Planet>)
    setDraft({})
    setMsg({ t: `Applied ${dirty.length} field${dirty.length > 1 ? 's' : ''}.`, ok: true })
  }

  const create = () => {
    const id = nextId(base)
    const p: Planet = {
      id, name: 'New World', x: 0, z: 0, grid: '—', gridAtlas: null, gx: 0, gy: 0,
      region: 'Outer Rim Territories', rawRegion: 'Outer Rim Territories',
      sector: null, sun: null, suns: null, moons: null, position: null,
      distance: null, day: null, year: null, diameter: null, gravity: null,
      image: null, note: '', n: 0.6, atlas: true, kind: 'world',
    }
    addPlanet(p)
    onPick(p)
    setMsg({ t: `Created #${id} at origin — now set its coordinates.`, ok: true })
  }

  const onImport = async (f: File) => {
    const n = importPatch(await f.text())
    setMsg(n === null ? { t: 'Not a patch file.' } : { t: `Imported ${n} amendments.`, ok: true })
  }

  return (
    <div className="editor">
      <Frame shape="chassis" />
      <div className="panel-head">
        Dataset
        <span className="count">{editCount()} amendments · {base.length.toLocaleString()} records</span>
      </div>

      <div className="panel-body">
        {!planet ? (
          <p className="quiet">Select a world on the map to edit it, or add a new one below.</p>
        ) : (
          <div className="grid-fields">
            {EDITABLE.map((f) => {
              const isDirty = dirty.includes(f.key)
              const set = (v: string) => setDraft((d) => ({ ...d, [f.key]: v }))
              return (
                <div key={f.key} className={`field${isDirty ? ' dirty' : ''}${f.type === 'textarea' ? ' wide' : ''}`}>
                  <label htmlFor={`f-${f.key}`}>{f.label}</label>
                  {f.type === 'region' ? (
                    <select id={`f-${f.key}`} value={value(f.key)} onChange={(e) => set(e.target.value)}>
                      {REGION_ORDER.map((r) => <option key={r}>{r}</option>)}
                    </select>
                  ) : f.type === 'textarea' ? (
                    <textarea id={`f-${f.key}`} value={value(f.key)} onChange={(e) => set(e.target.value)} />
                  ) : (
                    <input
                      id={`f-${f.key}`}
                      type={f.type === 'number' ? 'number' : 'text'}
                      step="any"
                      value={value(f.key)}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="toolbar">
        <button className="btn primary" disabled={!planet || !dirty.length} onClick={apply}>
          Apply{dirty.length ? ` (${dirty.length})` : ''}
        </button>
        <button className="btn" disabled={!dirty.length} onClick={() => setDraft({})}>Revert</button>
        <button className="btn" onClick={create}>Add world</button>
        {planet && (
          <button className="btn" onClick={() => { removePlanet(planet.id); onPick(null); setMsg({ t: `Hid ${planet.name}.`, ok: true }) }}>
            Delete
          </button>
        )}
        {planet && isEdited(planet.id) && (
          <button className="btn" onClick={() => { restorePlanet(planet.id); setMsg({ t: 'Restored as printed.', ok: true }) }}>
            Restore
          </button>
        )}

        <span className="spacer" />
        {msg && <span className={`hint ${msg.ok ? 'ok' : 'warn'}`}>{msg.t}</span>}

        <button className="btn" onClick={() => download('planets.json', exportMerged(base))} title="The full merged dataset — drop it into public/data/">
          Export dataset
        </button>
        <button className="btn" onClick={() => download('sw-galaxy-edits.json', exportPatch())} title="Just your amendments">
          Export edits
        </button>
        <button className="btn" onClick={() => file.current?.click()}>Import edits</button>
        <input
          ref={file} type="file" accept="application/json" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = '' }}
        />
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
