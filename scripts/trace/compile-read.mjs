/**
 * Merge the eye-read captions (trace/read/*.txt) with the measured symbols into
 * trace/plate-worlds.json, and audit the result against the printed index.
 *
 * Run: node scripts/trace/compile-read.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
const T = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'trace')
const J = (f) => JSON.parse(readFileSync(join(T, f), 'utf8'))
const g = J('plate-grid.json'), sym = J('symbols.json'), gaz = J('gazetteer.json').entries
const key = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const ref = (px, py) => `${String.fromCharCode(65 + Math.floor((px - g.colFirst) / g.colCell))}-${1 + Math.floor((py - g.rowFirst) / g.rowCell)}`
const index = new Map(gaz.map((e) => [key(e.name), e]))

const { data, info } = await sharp(join(T, '..', g.source)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
const at = (x, y) => { const p = (Math.round(y) * info.width + Math.round(x)) * 3; return [data[p], data[p + 1], data[p + 2]] }
/** Shapes the matcher got wrong, corrected against 32px crops of every mark: three large
 *  squares it scored as rings, two half-hidden rings it scored as diamonds. */
const SHAPE = { 'Guavian Drift': 'square', 'Voxx Cluster': 'square', 'Kaliida Nebula': 'square', Kintan: 'ring', Anoat: 'ring' }

const read = new Map(), extra = []
for (const f of readdirSync(join(T, 'read')).filter((f) => /^\d+\.txt$/.test(f)).sort()) {
  for (const line of readFileSync(join(T, 'read', f), 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    const m = /^(\S+)\s+(.+)$/.exec(line)
    if (line[0] === '@') { const [px, py, kind, r] = m[1].slice(1).split(','); extra.push({ px: +px, py: +py, kind, r: +r, name: m[2] }) }
    else { if (read.has(+m[1])) throw new Error('read twice: ' + line); read.set(+m[1], m[2]) }
  }
}
const all = []
for (const s of sym) { const name = read.get(s.id); if (name === 'x') continue; all.push({ ...s, name: name ?? null }) }
all.push(...extra)
const unread = all.filter((s) => !s.name)
const badges = all.filter((s) => s.name?.startsWith('#')).map((s) => ({ n: +s.name.slice(1), px: s.px, py: s.py }))
const worlds = []
for (const s of all) {
  if (!s.name || s.name.startsWith('#')) continue
  const names = s.name.split('|')
  for (const raw of names) {
    const name = raw.replace(/ \([A-Z]-\d+\)$/, '')
    const e = index.get(key(name))
    worlds.push({ name: e?.name && !/, The$/.test(e.name) ? e.name : name.replace(/^(.*), The$/, 'The $1'), px: s.px, py: s.py, kind: SHAPE[name] ?? s.kind, big: s.r >= 9.5, r: s.r, cell: ref(s.px, s.py), indexCell: e?.cell ?? null, inIndex: !!e, shares: names.length > 1 ? names.filter((n) => n !== raw) : undefined })
  }
}
const have = new Set(worlds.map((w) => key(w.name).replace(/^the/, '')))
const missing = gaz.filter((e) => !have.has(key(e.name).replace(/^the/, '')) && !have.has(key(e.name.replace(/, The$/, ''))))
const seen = {}; for (const w of worlds) (seen[key(w.name)] ??= []).push(w)
console.log(`${sym.length} symbols + ${extra.length} occluded → ${worlds.length} worlds, ${badges.length} badges, ${unread.length} unread`)
if (unread.length) console.log('UNREAD', unread.map((u) => `${u.id}@${u.px | 0},${u.py | 0} ${u.kind}${u.r}`).join('  '))
console.log('NOT IN INDEX', worlds.filter((w) => !w.inIndex).map((w) => w.name + ' ' + w.cell).join(', '))
console.log('DUPLICATED', Object.values(seen).filter((v) => v.length > 1).map((v) => v.map((w) => w.name + ' ' + w.cell).join(' / ')).join(', '))
console.log(`INDEX NAMES NOT FOUND (${missing.length})`, missing.map((e) => `${e.name} ${e.cell}`).join(', '))
const off = worlds.filter((w) => w.indexCell && w.indexCell !== w.cell)
const far = off.filter((w) => { const a = w.cell.split('-'), b = w.indexCell.split('-'); return Math.max(Math.abs(a[0].charCodeAt() - b[0].charCodeAt()), Math.abs(a[1] - b[1])) > 1 })
console.log(`SQUARE DIFFERS FROM INDEX: ${off.length} (${far.length} by more than one square)`); console.log(' ', off.map((w) => `${w.name} ${w.cell}≠${w.indexCell}${far.includes(w) ? '!!' : ''}`).join(', '))
console.log('badges', badges.map((b) => b.n).sort((a, b) => a - b).join(' '))
writeFileSync(join(T, 'plate-worlds.json'), JSON.stringify({ worlds, badges }, null, 0))
