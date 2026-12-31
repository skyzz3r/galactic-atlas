/** One pass over the whole MCP server, spoken to the way an agent does: npm run test:mcp. Needs Edge or Chrome, takes about half a minute. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const OUT = mkdtempSync(join(tmpdir(), 'atlas-test-')), p = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ATLAS_OUT: OUT } })
let id = 0
const asked = new Map(), told = []
// Anything on stdout that is not JSON throws here, as it would break a real client.
createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); if (m.id === undefined) told.push(m); else { asked.get(m.id)?.(m); asked.delete(m.id) } })
const rpc = (method, params) => new Promise((r) => { asked.set(++id, r); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`) })
const raw = async (name, args = {}, _meta) => (await rpc('tools/call', { name, arguments: args, _meta })).result
const call = async (...a) => { const r = await raw(...a), text = r.content.find((c) => c.type === 'text')?.text; assert(!r.isError, `${a[0]}: ${text}`); try { return JSON.parse(text) } catch { return text } }
const bad = async (name, args, like) => { const r = await raw(name, args); assert(r.isError, `${name} should have refused`); assert.match(r.content[0].text, like) }
/** The top boxes of an MP4 or MOV: all of the file must be accounted for. */
const boxes = (f) => { const d = readFileSync(f), all = []; for (let i = 0; i < d.length; ) { let n = d.readUInt32BE(i); if (n === 1) n = Number(d.readBigUInt64BE(i + 8)); assert(n >= 8 && i + n <= d.length, `${f} is broken at ${i}`); all.push(d.toString('latin1', i + 4, i + 8)); i += n } return all }

try {
  const hi = (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result
  assert.equal(hi.protocolVersion, '2025-06-18')
  p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const { tools } = (await rpc('tools/list')).result
  assert(tools.length >= 25 && tools.every((t) => t.description && t.inputSchema.type === 'object'))
  assert.equal((await rpc('nope')).error.code, -32601)

  assert.equal((await call('find', { query: 'Hoth' })).worlds[0].name, 'Hoth')
  await bad('facts', { world: 'Tatoine' }, /Tatooine/)
  await bad('project_new', { wat: 1 }, /no `wat`/)
  await call('project_new', { template: 'empty', world: 'Hoth', width: 640, height: 360, seconds: 4 })
  await call('camera', { keys: [{ t: 0, world: 'Hoth' }, { t: 2, world: 'Hoth', turn: 60 }] })
  await call('camera_path', { code: 'const w = lib.world("Hoth"); return { eye: [w.x + Math.cos(k), 0.6, w.z + 2], at: w.at }', to: 2 })
  const layer = await call('layer_set', { type: 'text', fields: { text: 'Test' } })
  assert.equal((await call('project_get', { layers: [layer.id] }))[0].p.text, 'Test')
  await bad('layer_set', { id: layer.id, fields: { size: 'big' } }, /number/)

  // A script draws, in a still and in a film; one that breaks says so and is gone.
  await call('script', { name: 'red', code: 'return { draw: (ctx, sight, p) => { ctx.fillStyle = "#f00"; ctx.fillRect(0, 0, 4000, 4000) } }' })
  const red = 'const b = await lib.studio.still(1, { w: 64, h: 36 }); const c = new OffscreenCanvas(64, 36).getContext("2d"); c.drawImage(await createImageBitmap(b), 0, 0); return [...c.getImageData(30, 18, 1, 1).data]'
  assert.deepEqual(await call('run_js', { code: red }), [255, 0, 0, 255])
  await call('script', { name: 'red', remove: true })
  assert.notDeepEqual(await call('run_js', { code: red }), [255, 0, 0, 255])
  await bad('script', { name: 'x', code: 'return { frame: () => { nope() } }' }, /nope is not defined/)
  assert.deepEqual(await call('script'), {})

  const see = await raw('see', { times: [0, 1, 2] })
  assert(see.content.some((c) => c.type === 'image' && c.data.length > 5000))
  assert((await raw('map', { go: 'Naboo', interface: 'none', width: 640, height: 360 })).content.some((c) => c.type === 'image'))

  // A short film with sound: its header is written last, over the start of the file.
  const n = 48000, wav = Buffer.alloc(44 + n * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.sin(i / 20) * 9000, 44 + i * 2)
  writeFileSync(join(OUT, 'tone.wav'), wav)
  await call('sound_set', { file: 'tone.wav' })
  const film = await call('film_export', { file: 'a', to: 1, moments: 1, format: 'prores4', wait_seconds: 60 }, { progressToken: 7 })
  assert.equal(film.state, 'done', film.error)
  assert.deepEqual(boxes(film.files[0]).filter((b) => /mdat|moov/.test(b)).sort(), ['mdat', 'moov'])
  assert(told.some((m) => m.params.progressToken === 7))
  await bad('film_export', { file: 'a.mov', format: 'prores4' }, /there already/)

  await call('project_save', { file: 'p' })
  const { link } = await call('project_link')
  for (const way of [{ file: 'p.json' }, { link }]) {
    await call('project_new', { template: 'empty' }); await call('project_open', way)
    const { layers } = await call('project_get') // a link gives them new ids
    assert.equal((await call('project_get', { layers: [layers[0].id] }))[0].p.text, 'Test')
  }

  await call('film_export', { file: 'long', format: 'prores', width: 1920, moments: 16, wait_seconds: 0 })
  await bad('see', {}, /being made/)
  assert.equal((await call('export_status', { stop: true })).state, 'stopped')
  assert(!readdirSync(OUT).some((f) => /long|\.part$/.test(f)), 'a stopped film left something behind')

  p.stdin.end()
  assert.equal(await new Promise((r) => p.once('exit', r)), 0)
  assert(!readdirSync(tmpdir()).some((d) => d.startsWith(`galactic-atlas-${p.pid}-`)), 'the browser profile was left behind')
  console.log(`MCP server: ${tools.length} tools, everything tried works.`)
} finally { p.kill(); if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true }) }
