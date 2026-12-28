/**
 * What does each world actually look like?
 *
 * Reads the infobox of every charted world from Wookieepedia (climate, terrain,
 * water, class, suns, moons, species, notable points) and saves the raw fields to
 * trace/lore/lore.json. Text facts only. Batched 50 titles a request, politely.
 *
 * Run: node scripts/lore.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const T = join(dirname(fileURLToPath(import.meta.url)), '..', 'trace')
const names = [...new Set(JSON.parse(readFileSync(join(T, 'plate-worlds.json'), 'utf8')).worlds.map((w) => w.name))]
const FILE = join(T, 'lore', 'lore.json')
const out = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
const API = 'https://starwars.fandom.com/api.php'
const KINDS = [/\{\{\s*(CelestialBody)\b/i, /\{\{\s*(SpaceStation|Nebula|StarCluster|Cluster|AsteroidField|Asteroid|Location|Structure|Star|StarSystem|System)\s*[\n|]/i]
async function fetchBatch(titles) {
  const u = new URL(API); u.search = new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvsection: '0', redirects: '1', format: 'json', formatversion: '2', titles: titles.join('|') })
  for (let k = 0; k < 4; k++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'sw-galaxy-map (personal project)' } }); if (r.ok) return await r.json(); console.log('http', r.status) } catch (e) { console.log(String(e)) } await new Promise((r) => setTimeout(r, 1500 * (k + 1))) }
  return null
}
const strip = (s) => s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{(?:C|Ref|cite)[^{}]*\}\}/gi, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/<br\s*\/?>/g, ', ').replace(/'''?|<[^>]+>/g, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\s*\n\s*\*+\s*/g, ', ').replace(/\s+/g, ' ').replace(/^[,\s*]+|[,\s]+$/g, '').trim()
function infobox(raw) {
  const t = raw.replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
  const m = KINDS[0].exec(t) ?? KINDS[1].exec(t); if (!m) return null
  let d = 0, e = m.index; for (; e < t.length; e++) { if (t.startsWith('{{', e)) { d++; e++ } else if (t.startsWith('}}', e)) { d--; e++; if (!d) break } }
  const body = t.slice(m.index + 2, e - 1), f = { kind: m[1].toLowerCase() }
  let depth = 0, cur = '', parts = []
  for (let i = 0; i < body.length; i++) { const two = body.slice(i, i + 2); if (two === '{{' || two === '[[') { depth++; cur += two; i++ } else if (two === '}}' || two === ']]') { depth--; cur += two; i++ } else if (body[i] === '|' && !depth) { parts.push(cur); cur = '' } else cur += body[i] }
  parts.push(cur)
  for (const p of parts.slice(1)) { const i = p.indexOf('='); if (i < 0) continue; const k = p.slice(0, i).trim().toLowerCase(), v = strip(p.slice(i + 1)); if (v && /^(climate|terrain|water|class|type|atmosphere|suns|moons|sun|diameter|species|primary species|points|flora|fauna|population|city|cities|interest|system|region|sector|gravity|day|year|otherspecies|language|affiliation|imports|exports)$/.test(k)) f[k] = v.slice(0, 260) }
  // One plain sentence of the lead, for descriptions the infobox misses (rings, gas giants...).
  const lead = strip(t.slice(e + 1).replace(/\{\{[^{}]*\}\}/g, '')); f.lead = lead.slice(0, 700)
  return f
}
const VARIANTS = [(n) => n, (n) => n + ' (planet)', (n) => n + '/Legends', (n) => n + ' system', (n) => n + ' (moon)', (n) => n + ' (station)', (n) => n + ' Prime', (n) => n + ' (planet)/Legends', (n) => n + ' system/Legends']
for (const [vi, v] of VARIANTS.entries()) {
  const need = names.filter((n) => { const o = out[n]; if (!o) return true; const full = o.climate || o.terrain || /gas giant/i.test(o.class || o.type || o.lead || ''); return !full && !o.tried?.includes(vi) })
  console.log('variant', vi, 'need', need.length)
  for (let i = 0; i < need.length; i += 50) {
    const chunk = need.slice(i, i + 50), title = new Map(chunk.map((n) => [v(n), n]))
    const j = await fetchBatch([...title.keys()]); if (!j?.query) continue
    const map = new Map([...title.keys()].map((t) => [t, t])); for (const r of [...(j.query.normalized || []), ...(j.query.redirects || [])]) for (const [a, b] of map) if (b === r.from) map.set(a, r.to)
    const pages = new Map((j.query.pages || []).map((p) => [p.title, p]))
    for (const [t0, t1] of map) { const n = title.get(t0), p = pages.get(t1), o = (out[n] ??= {}); (o.tried ??= []).push(vi); const c = p?.revisions?.[0]?.content; if (!c) continue; const f = infobox(c); if (!f) continue; if (o.kind === 'celestialbody' && f.kind !== 'celestialbody') continue; if (f.kind === 'celestialbody' && o.kind !== 'celestialbody') { const { tried } = o; for (const k in o) delete o[k]; o.tried = tried } for (const k in f) if (!o[k]) o[k] = f[k]; o.page ??= t1 }
    writeFileSync(FILE, JSON.stringify(out)); await new Promise((r) => setTimeout(r, 250))
  }
}
const v = Object.values(out)
console.log(names.length, 'names;', v.filter((o) => o.kind).length, 'found;', v.filter((o) => o.terrain).length, 'terrain;', v.filter((o) => o.climate).length, 'climate;', v.filter((o) => o.water).length, 'water;', v.filter((o) => o.moons).length, 'moons')
