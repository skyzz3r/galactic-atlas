/**
 * Prints the moving stills in the studio's library: twelve moments of every template, shot and
 * look side by side, made by the studio itself.
 *
 *   npm run dev              in one window
 *   node scripts/studio-stills.mjs [t-profile s-orbit l-noir ...]
 *
 * Needs Edge or Chrome (BROWSER=path to use another one). Takes about two minutes for all.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'studio'), PORT = 9511, W = 256, H = 144, N = 12
const exe = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', dir = mkdtempSync(join(tmpdir(), 'stills-')), only = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const browser = spawn(exe, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, '--window-size=1280,800', '--no-first-run', '--force_high_performance_gpu', process.env.SITE ?? 'http://localhost:5180/#studio'], { stdio: 'ignore' })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
let ws, id = 0
const waits = new Map(), cmd = (method, params = {}) => new Promise((r) => { waits.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (s) => { const r = await cmd('Runtime.evaluate', { expression: `(async()=>{${s}\n})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value }
try {
  let page
  for (let i = 0; i < 60 && !page; i++) { await wait(300); page = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page' && x.url.includes('studio'))).catch(() => null) }
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r))
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waits.get(m.id)?.(m.result ?? m.error); waits.delete(m.id) }
  // The page may still be on its way in: anything asked of it then is lost.
  for (let i = 0; i < 200; i++) { const r = await cmd('Runtime.evaluate', { expression: '!!(globalThis.studio && studio.player.stage.parts.life.has("munificent"))', returnByValue: true }); if (r?.result?.value) break; await wait(300) }
  await wait(1500)
  await js(`
    const { store, recipes: R, ground: g } = studio, of = (n) => g.planets.find((p) => p.name === n).id, frame = { ...store.project, w: 1920, h: 1080, fps: 30 }
    const about = (id, more = {}) => ({ id: of(id), to: of('Hoth'), route: 1, region: 'Hutt Space', ...more })
    // [project, from, to] of everything there is a still of.
    globalThis.piece = (k) => { const [kind, n] = [k[0], k.slice(2)]
      if (kind === 't') { const p = R.start(R.TEMPLATES.find((t) => t.k === n), frame, g, about(n === 'journey' ? 'Tatooine' : n === 'number' || n === 'loop' ? 'Bespin' : n === 'cutout' ? 'Naboo' : 'Tatooine')); return [p, p.dur * 0.02, p.dur * (n === 'crawl' ? 0.6 : 0.97)] }
      const empty = R.start(R.TEMPLATES.find((t) => t.k === 'empty'), frame, g, about('Naboo')), s = R.SHOTS.find((x) => x.k === (kind === 's' ? n : 'orbit')), p = R.addShot(empty, g, about('Naboo'), s, 'cut', 0, s.len)
      return kind === 's' ? [p, 0, s.len * 0.99] : [R.wear(p, R.LOOKS.find((l) => l.k === n)), s.len * 0.3, s.len * 0.62] }`)
  const all = await js(`const R=studio.recipes; return [...R.TEMPLATES.map((t) => 't-' + t.k), ...R.SHOTS.map((s) => 's-' + s.k), ...R.LOOKS.map((l) => 'l-' + l.k)]`)
  for (const k of all.filter((x) => !only.length || only.includes(x))) {
    const shots = await js(`const [p, a, b] = piece('${k}'); studio.store.open(p); const out = []
      for (let i = 0; i < ${N}; i++) { const f = await studio.still(a + (b - a) * i / ${N - 1}, { w: ${W * 2}, h: ${H * 2} }); out.push(await new Promise((r) => { const x = new FileReader(); x.onload = () => r(x.result.split(',')[1]); x.readAsDataURL(f) })) } return out`)
    const cells = await Promise.all(shots.map((s) => sharp(Buffer.from(s, 'base64')).resize(W, H).png().toBuffer()))
    const file = join(OUT, `${k}.webp`), info = await sharp({ create: { width: W * N, height: H, channels: 3, background: '#1a222a' } }).composite(cells.map((input, i) => ({ input, left: i * W, top: 0 }))).webp({ quality: 62, effort: 6 }).toFile(file)
    console.log(k, `${Math.round(info.size / 1024)} kB`)
  }
} finally { ws?.close(); browser.kill(); await wait(800); try { rmSync(dir, { recursive: true, force: true }) } catch { /* the browser may still be letting go of it */ } }
process.exit(0)
