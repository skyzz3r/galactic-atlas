#!/usr/bin/env node
/**
 * Galactic Atlas as an MCP server: any agent can run the map, the studio and the engine under them.
 *
 *   node mcp/server.mjs          speaks MCP on stdin and stdout
 *
 * It serves the app itself, opens it in a hidden Edge or Chrome of its own, and works there through
 * page.js. The browser starts with the first tool that needs it and ends with the server.
 *
 *   ATLAS_BROWSER   path of the browser, if it is not found by itself
 *   ATLAS_OUT       folder for files given without a full path (default: output/ in the project)
 *   ATLAS_SHOW=1    open the browser in a window from the start
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { TOOLS, PROMPTS } from './tools.mjs'

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..'), OUT = process.env.ATLAS_OUT ? resolve(process.env.ATLAS_OUT) : join(ROOT, 'output')
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), note = (...a) => console.error('[atlas]', ...a)

// -- files, for the page: it can only reach those handed to it here, by a name nobody can guess -----------

const doors = new Map()
const door = (what) => { const id = randomUUID(); doors.set(id, what); return { url: `/__atlas/${id}`, shut: () => doors.delete(id) } }
async function files(req, res) {
  const u = new URL(req.url, 'http://x'), d = doors.get(u.pathname.slice(1))
  const say = (code, t = '') => { res.statusCode = code; res.end(t) }
  if (!d) return say(404, 'No such file.')
  try {
    if (req.method === 'GET' && d.read) return createReadStream(d.read).on('error', (e) => say(500, e.message)).pipe(res)
    const parts = []
    for await (const p of req) parts.push(p)
    const body = Buffer.concat(parts)
    if (d.file) for (let at = +u.searchParams.get('at'), n = 0; n < body.length; ) n += (await d.file.write(body, n, body.length - n, at + n)).bytesWritten
    else await writeFile(join(d.dir, basename(u.searchParams.get('name'))), body)
    say(204)
  } catch (e) { say(500, e.message) }
}
const extOf = (f) => extname(f).slice(1).toLowerCase()
/** Where a file goes. Nothing that is there already is written over unless asked for. */
async function place(file, overwrite, ...exts) {
  let to = isAbsolute(file) ? file : resolve(OUT, file)
  if (exts.length && !exts.includes(extOf(to))) { if (extOf(to) && /^(mp4|mov|webm|zip|wav|png|jpe?g|webp|json|csv|txt|srt|link)$/.test(extOf(to))) throw new Error(`This makes a .${exts[0]} file, not .${extOf(to)}.`); to += `.${exts[0]}` }
  if (existsSync(to) && !overwrite) throw new Error(`${to} is there already. Take another name, or say overwrite: true.`)
  await mkdir(dirname(to), { recursive: true })
  return to
}
async function given(file) { const f = isAbsolute(file) ? file : existsSync(resolve(OUT, file)) ? resolve(OUT, file) : resolve(file), s = await stat(f).catch(() => null); if (!s?.isFile()) throw new Error(`There is no file ${f}.`); return f }

// -- the browser ------------------------------------------------------------------------------------------

function browser() {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean), all = [
    process.env.ATLAS_BROWSER, ...pf.flatMap((d) => ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe', 'Chromium/Application/chrome.exe'].map((x) => join(d, x))),
    ...['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].flatMap((x) => [`/Applications/${x}.app/Contents/MacOS/${x}`, join(homedir(), `Applications/${x}.app/Contents/MacOS/${x}`)]),
    ...['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'chromium', 'chromium-browser', 'brave-browser'].flatMap((x) => [`/usr/bin/${x}`, `/snap/bin/${x}`, `/opt/google/chrome/${x}`]),
  ].filter(Boolean)
  const f = all.find((x) => existsSync(x))
  if (!f) throw new Error('No Edge, Chrome, Brave or Chromium was found. Set ATLAS_BROWSER to the path of one.')
  return f
}
/** Profiles of servers that were ended the hard way. Each carries the process id of its own. */
function sweep() {
  for (const d of readdirSync(tmpdir())) {
    const pid = +(/^galactic-atlas-(\d+)-/.exec(d)?.[1] ?? 0)
    if (!pid || pid === process.pid) continue
    try { process.kill(pid, 0) } catch (e) { if (e.code === 'ESRCH') try { rmSync(join(tmpdir(), d), { recursive: true, force: true }) } catch { /* next time */ } }
  }
}

let swept = null, site = null, show = process.env.ATLAS_SHOW === '1', up = null, saved = null
const scripts = new Map()

async function serve() {
  const vite = await import('vite').catch(() => { throw new Error(`The project's packages are missing. Run \`npm install\` in ${ROOT} first.`) })
  // On stdout there is only MCP.
  const log = { hasWarned: false, info() {}, warn: (m) => note(m), warnOnce: (m) => note(m), error: (m) => note(m), clearScreen() {}, hasErrorLogged: () => false }
  const v = await vite.createServer({
    root: ROOT, customLogger: log, clearScreen: false, cacheDir: join(ROOT, 'node_modules/.vite-mcp'), optimizeDeps: { entries: ['index.html', 'mcp/page.js'] },
    // Files edited meanwhile must not pull the page out from under a film.
    // As middleware: with a server of its own, Vite ends the whole process as soon as stdin closes.
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    plugins: [{ name: 'atlas-files', configureServer: (s) => { s.middlewares.use('/__atlas', files) } }],
  })
  const h = createServer(v.middlewares)
  await new Promise((ok, no) => h.once('error', no).listen(0, '127.0.0.1', ok))
  return { v, h, url: `http://127.0.0.1:${h.address().port}` }
}

/** A browser with the app in it. Spoken to over a pipe: no port that others could use, and it ends when this does. */
async function launch() {
  site ??= serve()
  let url
  try { ({ url } = await site) } catch (e) { site = null; throw e }
  sweep()
  const dir = mkdtempSync(join(tmpdir(), `galactic-atlas-${process.pid}-`))
  const p = spawn(browser(), [...(show ? [`--app=${url}/#studio`] : ['--headless=new', 'about:blank']), '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--window-size=1600,940', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio',
    '--force_high_performance_gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--hide-crash-restore-bubble'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const [, , , to, from] = p.stdio, asks = new Map(), b = { p, dir, dead: '', log: [], session: undefined }
  let id = 0, rest = []
  const die = (why) => { if (b.dead) return; b.dead = why; for (const a of asks.values()) a.no(new Error(why)); asks.clear(); if (up?.b === b) up = null }
  b.send = (method, params = {}, session = b.session) => new Promise((ok, no) => { if (b.dead) return no(new Error(b.dead)); asks.set(++id, { ok, no }); to.write(`${JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) })}\0`) })
  from.on('data', (d) => {
    for (let i; (i = d.indexOf(0)) >= 0; d = d.subarray(i + 1)) {
      const m = JSON.parse(Buffer.concat([...rest, d.subarray(0, i)]).toString()); rest = []
      if (m.id) { const a = asks.get(m.id); asks.delete(m.id); if (m.error) a?.no(new Error(m.error.message)); else a?.ok(m.result) }
      else if (m.method === 'Runtime.exceptionThrown') b.log.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
      else if (m.method === 'Runtime.consoleAPICalled' && /error|warning/.test(m.params.type)) b.log.push(m.params.args.map((a) => a.value ?? a.description).join(' '))
      else if (m.method === 'Inspector.targetCrashed') { die('The page crashed. Ask again and it starts over, with the project as it was.'); p.kill() }
      else if (m.method === 'Target.targetDestroyed' && m.params.targetId === b.target) { die('The window was closed. Ask again and it opens a new one, with the project as it was.'); p.kill() }
      if (b.log.length > 60) b.log.splice(0, 30)
    }
    if (d.length) rest.push(d)
  })
  for (const s of [to, from]) s.on('error', () => {})
  p.on('error', (e) => die(`The browser did not start: ${e.message}`))
  p.on('exit', () => { die('The browser ended. Ask again and it starts over, with the project as it was.'); swept = clean(dir) })
  try {
    let t
    for (let i = 0; i < 100 && !t; i++) { t = (await b.send('Target.getTargets', {}, null)).targetInfos.find((x) => x.type === 'page'); if (!t) await wait(100) }
    if (!t) throw new Error('The browser opened no page.')
    b.target = t.targetId
    b.session = (await b.send('Target.attachToTarget', { targetId: t.targetId, flatten: true }, null)).sessionId
    await b.send('Target.setDiscoverTargets', { discover: true }, null)
    await b.send('Runtime.enable'); await b.send('Page.enable'); await b.send('Inspector.enable')
    if (!show) await b.send('Page.navigate', { url: `${url}/#studio` })
    const js = (expression) => b.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    // Packages are made ready the first time, which can take half a minute.
    const end = Date.now() + 180000
    for (;;) {
      const r = await js(`location.href.startsWith(${JSON.stringify(url)}) && !!globalThis.galaxy && import('/mcp/page.js').then(() => 'ready', (e) => 'no ' + e.message)`).catch((e) => { if (b.dead) throw e; return null }), v = r?.result?.value
      if (v === 'ready') break
      if (v) note(v)
      if (Date.now() > end) throw new Error(`The app did not start.${b.log.length ? ` The page says: ${b.log.at(-1).slice(0, 400)}` : ''}`)
      await wait(300)
    }
    b.call = async (f, args) => {
      const r = await js(`atlas(${JSON.stringify(f)}, ${JSON.stringify(args ?? {})})`)
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      const v = r.result.value
      if (v.odd) note(v.odd)
      if (v.bad !== undefined) throw new Error(v.bad)
      return v.ok
    }
    if (saved) await b.call('open', { project: saved })
    for (const [name, s] of scripts) await b.call('script', { name, code: s.code }).catch((e) => { scripts.delete(name); note(e.message) })
    return b
  } catch (e) { p.kill(); throw e }
}
/** Its helpers let go of the folder a little later than the browser itself, and may even make it anew. */
const clean = async (dir) => { for (let i = 0; i < 20 && existsSync(dir); i++) { await rm(dir, { recursive: true, force: true }).catch(() => {}); await wait(250) } }
/** The browser, started if it is not running. */
function page() { return (up ??= (() => { const o = { b: null }; o.ready = launch().then((b) => { o.b = b; if (b.dead) throw new Error(b.dead); return b }, (e) => { if (up === o) up = null; throw e }); return o })()).ready }
const close = async () => { const was = up; up = null; const b = await was?.ready.catch(() => null); if (!b) return; const gone = new Promise((r) => b.p.once('exit', r)); b.send('Browser.close', {}, null).catch(() => {}); const late = setTimeout(() => b.p.kill(), 3000); await gone; clearTimeout(late); await swept }

// -- films, one at a time, going on while other questions are answered ------------------------------------------

let job = null, count = 0
const told = () => job && { id: job.id, state: job.state, ...(job.state === 'working' ? { frame: job.done, of: job.of, percent: Math.floor((100 * job.done) / job.of), seconds_left: job.left, now: job.now } : {}), files: job.files, ...(job.replaced ? { made_way: job.replaced } : {}), seconds: Math.round(((job.end ?? Date.now()) - job.began) / 1000), ...(job.missed.length ? { not_made: job.missed } : {}), ...(job.error ? { error: job.error } : {}) }
async function film(a) {
  if (job?.state === 'working') throw new Error('A film is being made already. Ask `export_status` how far it is, or stop it there.')
  const { file, overwrite, ...ask } = a, b = await page(), { order, ext, name, frames, about, worlds, replaced } = await b.call('order', ask), loose = order.as === 'png' && !/\.zip$/i.test(file)
  const safe = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim() || 'film', list = []
  if (worlds) for (const w of worlds) list.push({ w, to: loose ? join(file, safe(w.name)) : join(file, `${safe(w.name)}.${ext}`) })
  else list.push({ w: null, to: file })
  for (const x of list) { x.to = await place(x.to, overwrite || loose, ...(loose ? [] : [ext])); if (loose) { if (existsSync(x.to) && readdirSync(x.to).length && !overwrite) throw new Error(`The folder ${x.to} is not empty. Take another name, or say overwrite: true.`); await mkdir(x.to, { recursive: true }) } }
  const j = (job = { id: `film-${++count}`, state: 'working', done: 0, of: frames * list.length, left: null, files: [], missed: [], began: Date.now(), stop: false, replaced })
  j.over = (async () => {
    for (const [i, x] of list.entries()) {
      if (j.stop) { j.state = 'stopped'; break }
      const part = `${x.to}.part`, h = loose ? null : await open(part, 'w'), d = door(loose ? { dir: x.to } : { file: h })
      j.now = x.w?.name
      const watch = setInterval(async () => { const v = await b.call('news').catch(() => null); if (v?.done) { j.done = i * frames + v.done; const s = (Date.now() - j.began) / 1000; j.left = Math.round(((j.of - j.done) * s) / j.done) } }, 500)
      try { await b.call('film', { order, url: d.url, dir: loose, about, world: x.w?.id, name: safe(name) }); await h?.close(); if (!loose) { await rm(x.to, { force: true }); await rename(part, x.to) } j.files.push(x.to) }
      catch (e) { await h?.close().catch(() => {}); if (!loose) await rm(part, { force: true }).catch(() => {}); if (j.stop || b.dead || list.length === 1) { j.state = j.stop ? 'stopped' : 'failed'; if (!j.stop) j.error = e.message; break } j.missed.push(`${x.w.name}: ${e.message}`) }
      finally { clearInterval(watch); d.shut() }
    }
    if (j.state === 'working') { j.state = j.files.length ? 'done' : 'failed'; j.done = j.of }
    j.end = Date.now()
  })().catch((e) => { j.state = 'failed'; j.error = e.message; j.end = Date.now() })
  return j
}
/** Wait for it a while, telling the client how it goes. */
async function follow(seconds, tell) { const j = job, end = Date.now() + seconds * 1000; while (j.state === 'working' && Date.now() < end) { await Promise.race([j.over, wait(1000)]); tell?.(j.done, j.of) } return told() }

// -- the tools ---------------------------------------------------------------------------------------------------

const call = async (f, a) => (await page()).call(f, a)
/** An answer that is MCP content already. Anything else is data and goes out as JSON. */
class Content { constructor(list) { this.list = list } }
const content = (...list) => new Content(list)
const pictures = (r, type) => r.pictures.map((data) => ({ type: 'image', data, mimeType: type }))
async function bring(file, kind) { const f = await given(file), d = door({ read: f }); try { return await call('file_add', { url: d.url, name: basename(f), kind }) } finally { d.shut() } }
const kindOf = (f) => ({ png: 'picture', jpg: 'picture', jpeg: 'picture', webp: 'picture', avif: 'picture', gif: 'picture', svg: 'picture', wav: 'sound', mp3: 'sound', m4a: 'sound', aac: 'sound', ogg: 'sound', opus: 'sound', flac: 'sound', ttf: 'font', otf: 'font', woff: 'font', woff2: 'font', cube: 'lut' })[extOf(f)] ?? 'other'
const code = async (a) => { if ((a.code === undefined) === (a.file === undefined)) throw new Error('Give either `code` or the `file` it is in.'); return a.code ?? readFile(await given(a.file), 'utf8') }
/** What changes the project, and with it what has to survive a browser that ends. */
const KEEP = new Set(['project_new', 'project_open', 'project_patch', 'undo', 'shot_add', 'camera', 'camera_path', 'layer_set', 'remove', 'look', 'world_dress', 'file_add', 'sound_set', 'run_js'])

const own = {
  guide: async () => readFile(join(HERE, 'guide.md'), 'utf8'),
  find: (a) => call('find', a), facts: (a) => call('facts', a), catalog: (a) => call('catalog', a),
  async map({ width = 1280, height = 720, interface: ui = 'all', file, overwrite, picture = true, ...a }) {
    const to = file && (await place(file, overwrite, 'png', 'jpg', 'jpeg')), b = await page()
    await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    try {
      const r = await b.call('map', a)
      if (!picture && !file) return r
      const css = { all: '', names: '.app > :not(canvas, .overlay) { opacity: 0 !important; transition: none !important }', none: '.app > :not(canvas) { opacity: 0 !important; transition: none !important }' }[ui]
      await b.send('Runtime.evaluate', { expression: `document.head.insertAdjacentHTML('beforeend', '<style id="atlas-hide">${css}</style>'); new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`, awaitPromise: true })
      const png = to && extOf(to) === 'png', s = await b.send('Page.captureScreenshot', { format: png ? 'png' : 'jpeg', ...(png ? {} : { quality: 88 }) })
      await b.send('Runtime.evaluate', { expression: `document.getElementById('atlas-hide').remove()` })
      if (to) await writeFile(to, Buffer.from(s.data, 'base64'))
      return content({ type: 'text', text: JSON.stringify({ ...r, file: to }) }, ...(picture ? [{ type: 'image', data: s.data, mimeType: png ? 'image/png' : 'image/jpeg' }] : []))
    } finally { await b.send('Emulation.clearDeviceMetricsOverride').catch(() => {}) }
  },
  project_new: ({ width, height, ...a }) => call('start', { ...a, w: width, h: height }),
  project_get: (a) => (a.layers ? call('layer_get', { ids: a.layers }) : call('project', a)),
  project_patch: (a) => call('patch', a), undo: (a) => call('undo', a),
  async project_save({ file, overwrite }) { const to = await place(file, overwrite, 'json'); await writeFile(to, Buffer.from(await call('pack'), 'base64')); return { file: to, ...(scripts.size ? { note: `Scripts are not part of a project: keep the code of ${[...scripts.keys()].join(', ')} in files of its own.` } : {}) } },
  async project_open({ file, link, project }) {
    if ([file, link, project].filter((x) => x !== undefined).length !== 1) throw new Error('Give one of `file`, `link` or `project`.')
    if (!file) return call('open', { link, project })
    const d = door({ read: await given(file) }); try { return await call('open', { url: d.url }) } finally { d.shut() }
  },
  async project_link({ site: at = 'https://galactic-atlas-ecru.vercel.app/' }) { const r = await call('link'); return { link: at.replace(/#.*$/, '') + r.hash, left_out: r.left_out } },
  shot_add: (a) => call('shot', a), camera: (a) => call('camera', a),
  async camera_path({ file, ...a }) { return call('camera_path', { ...a, code: await code({ code: a.code, file }) }) },
  layer_set: (a) => call('layer', a), remove: (a) => call('remove', a), look: (a) => call('look', a), world_dress: (a) => call('dress', a),
  file_add: ({ file, kind }) => bring(file, kind ?? kindOf(file)),
  async sound_set({ file, ...a }) { return call('sound', file ? { name: basename(file), ...a, src: (await bring(file, 'sound')).id } : a) },
  async see({ times = [0], width, height, what, sheet, file, overwrite, picture = true }) {
    const type = file && extOf(file) === 'webp' ? 'webp' : file && /^jpe?g$/.test(extOf(file)) ? 'jpeg' : file && !sheet ? 'png' : 'jpeg', to = file && (await place(file, overwrite || (times.length > 1 && !sheet), ...(sheet ? ['jpg', 'jpeg'] : type === 'jpeg' ? ['jpg', 'jpeg'] : [type])))
    const all = []
    if (to && !sheet) {
      for (const [i, t] of times.entries()) { const f = times.length > 1 ? to.replace(/(\.\w+)$/, `-${String(i + 1).padStart(3, '0')}$1`) : to; if (f !== to) await place(f, overwrite); all.push([t, f]) }
      let r
      for (const [t, f] of all) { r = await call('still', { times: [t], w: width, h: height, as: type, what }); await writeFile(f, Buffer.from(r.pictures[0], 'base64')) }
      const small = picture ? await call(times.length > 1 ? 'sheet' : 'still', times.length > 1 ? { times: times.slice(0, 24), what } : { times, what }) : null
      return content({ type: 'text', text: JSON.stringify({ files: all.map((x) => x[1]), width: r.w, height: r.h }) }, ...(small ? pictures(small, 'image/jpeg') : []))
    }
    const r = await call(sheet ?? times.length > 1 ? 'sheet' : 'still', { times, w: width, ...(sheet ?? times.length > 1 ? {} : { h: height }), what })
    if (to) await writeFile(to, Buffer.from(r.pictures[0], 'base64'))
    return content({ type: 'text', text: JSON.stringify({ times, width: r.w, height: r.h, file: to }) }, ...pictures(r, 'image/jpeg'))
  },
  frame_info: (a) => call('frame', a),
  async film_export({ wait_seconds = 40, format, width, height, ...a }, tell) { await film({ ...a, as: format, w: width, h: height }); return follow(wait_seconds, tell) },
  async export_status({ wait_seconds = 30, stop }, tell) { if (!job) return { state: 'nothing was exported yet' }; if (stop && job.state === 'working') { job.stop = true; while (job.state === 'working') { await call('stop').catch(() => {}); await Promise.race([job.over, wait(200)]) } return told() } return follow(wait_seconds, tell) },
  async track({ format, width, file, overwrite, ...a }) { const to = await place(file, overwrite, { csv: 'csv', 'after-effects': 'txt', camera: 'json', srt: 'srt' }[format]); await writeFile(to, await call('track', { ...a, as: format, w: width })); return { file: to } },
  async script({ name, code: c, file, remove, at }) {
    if (remove) { const r = await call('script_remove', { name }); if (name === undefined) scripts.clear(); else scripts.delete(name); return r }
    if (name === undefined && c === undefined && file === undefined) return Object.fromEntries([...scripts].map(([k, s]) => [k, s.code]))
    if (!name) throw new Error('A script needs a `name`.')
    const text = await code({ code: c, file }), r = await call('script', { name, code: text, t: at }).catch((e) => { scripts.delete(name); throw e }); scripts.set(name, { code: text }); return r
  },
  async run_js({ where, ...a }) { const r = await call('js', { code: await code(a), where }); return r?.base64 && r.type?.startsWith('image/') ? content({ type: 'image', data: r.base64, mimeType: r.type }) : r },
  async window({ show: want }) {
    if (job?.state === 'working') throw new Error('A film is being made. The browser cannot be changed meanwhile.')
    if (want !== show || !up) { if (up) saved = (await call('snapshot').catch(() => null)) ?? saved; await close(); show = want; await page() }
    return { showing: show, note: show ? 'The studio is open in a window of its own. What the person changes there and what the tools change is the same project.' : 'Working out of sight.' }
  },
  async status() { const b = up?.b; return { running: !!b, showing: show, output_folder: OUT, film: told() ?? 'none yet', scripts: [...scripts.keys()], page_warnings: b?.log.slice(-8) ?? [] } },
}

/** Check what was asked against the tool's own schema, and say it in words an agent can act on. */
function fits(v, s, path = '') {
  if (s.anyOf) { if (!s.anyOf.some((x) => { try { fits(v, x, path); return true } catch { return false } })) throw new Error(`\`${path}\` should be ${s.description ?? 'something else'}.`); return }
  const is = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v, want = [s.type ?? []].flat()
  if (want.length && !want.some((t) => t === is || (t === 'integer' && Number.isInteger(v)))) throw new Error(`\`${path || 'arguments'}\` should be ${want.join(' or ')}, not ${is}.`)
  if (is === 'number' && !Number.isFinite(v)) throw new Error(`\`${path}\` is not a number.`)
  if (s.enum && !s.enum.includes(v)) throw new Error(`\`${path}\` is one of: ${s.enum.join(', ')}.`)
  if (is === 'number' && (v < (s.minimum ?? -Infinity) || v > (s.maximum ?? Infinity))) throw new Error(`\`${path}\` goes from ${s.minimum ?? 'anything'} to ${s.maximum ?? 'anything'}.`)
  if (is === 'array') { if (v.length < (s.minItems ?? 0)) throw new Error(`\`${path}\` needs at least ${s.minItems}.`); if (v.length > (s.maxItems ?? Infinity)) throw new Error(`\`${path}\` takes at most ${s.maxItems}.`); if (s.items) v.forEach((x, i) => fits(x, s.items, `${path}[${i}]`)) }
  if (is === 'object' && s.properties) {
    for (const k of s.required ?? []) if (v[k] === undefined) throw new Error(`\`${path ? `${path}.` : ''}${k}\` is missing: ${s.properties[k].description ?? ''}`)
    for (const [k, x] of Object.entries(v)) { if (s.properties[k]) { if (x !== undefined) fits(x, s.properties[k], path ? `${path}.${k}` : k) } else if (s.additionalProperties === false) throw new Error(`There is no \`${path ? `${path}.` : ''}${k}\` here. It takes: ${Object.keys(s.properties).join(', ') || 'nothing'}.`) }
  }
}

// -- MCP ---------------------------------------------------------------------------------------------------------

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'], { version } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
const RESOURCES = [
  { uri: 'atlas://guide', name: 'guide', title: 'How to make films with the Galactic Atlas', mimeType: 'text/markdown' },
  { uri: 'atlas://project', name: 'project', title: 'The open studio project, in full', mimeType: 'application/json' },
  { uri: 'atlas://catalog', name: 'catalog', title: 'Templates, shots, looks, formats', mimeType: 'application/json' },
]
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`), no = (code, message) => Object.assign(new Error(message), { code })
// The engine does one thing at a time, so the tools take turns. Questions that need no engine do not wait.
let turn = Promise.resolve()
const FREE = new Set(['guide', 'status', 'export_status']), WHILE = new Set([...FREE, 'find', 'facts', 'catalog', 'window', 'film_export'])

async function answer(method, a = {}) {
  switch (method) {
    case 'initialize': return { protocolVersion: VERSIONS.includes(a.protocolVersion) ? a.protocolVersion : VERSIONS[0], capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: 'galactic-atlas', title: 'Galactic Atlas', version }, instructions: 'A 3D map of the Star Wars galaxy with a film studio in it. Read `guide` before the first film. The usual way: `project_new` from a template, change it with `shot_add`, `camera`, `layer_set` and `look`, check with `see`, then `film_export`. What the studio has no tool for, `script`, `camera_path` and `run_js` do on the engine itself.' }
    case 'ping': return {}
    case 'tools/list': return { tools: TOOLS }
    case 'resources/list': return { resources: RESOURCES }
    case 'resources/templates/list': return { resourceTemplates: [] }
    case 'resources/read': { const r = RESOURCES.find((x) => x.uri === a.uri); if (!r) throw no(-32002, `There is no resource ${a.uri}.`); const v = r.name === 'guide' ? await own.guide() : r.name === 'project' ? await own.project_get({ full: true }) : await own.catalog({}); return { contents: [{ uri: r.uri, mimeType: r.mimeType, text: typeof v === 'string' ? v : JSON.stringify(v) }] } }
    case 'prompts/list': return { prompts: PROMPTS.map(({ text: _, ...p }) => p) }
    case 'prompts/get': { const p = PROMPTS.find((x) => x.name === a.name); if (!p) throw no(-32602, `There is no prompt ${a.name}.`); const miss = p.arguments.find((x) => x.required && !a.arguments?.[x.name]); if (miss) throw no(-32602, `The prompt needs \`${miss.name}\`.`); return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(a.arguments ?? {}) } }] } }
    case 'tools/call': {
      const t = TOOLS.find((x) => x.name === a.name)
      if (!t) throw no(-32602, `There is no tool ${a.name}.`)
      const token = a._meta?.progressToken, tell = token === undefined ? undefined : (progress, total) => out({ method: 'notifications/progress', params: { progressToken: token, progress, total } })
      const work = async () => { fits(a.arguments ?? {}, t.inputSchema); if (job?.state === 'working' && !WHILE.has(t.name)) throw new Error('A film is being made. Ask `export_status` how far it is, or stop it there.'); const v = await own[t.name](a.arguments ?? {}, tell); if (KEEP.has(t.name)) saved = (await call('snapshot').catch(() => null)) ?? saved; return v }
      try {
        let v
        if (FREE.has(t.name)) v = await work()
        else { const mine = turn.then(work); turn = mine.catch(() => {}); v = await mine }
        return { content: v instanceof Content ? v.list : [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v ?? null) }] }
      } catch (e) { return { content: [{ type: 'text', text: e.message }], isError: true } }
    }
    default: throw no(-32601, `This server does not know ${method}.`)
  }
}
async function hear(line) {
  if (!line.trim()) return
  let m
  try { m = JSON.parse(line) } catch { return out({ id: null, error: { code: -32700, message: 'That was not JSON.' } }) }
  if (Array.isArray(m)) return void m.forEach((x) => hear(JSON.stringify(x)))
  if (m.id === undefined || m.id === null || !m.method) return // a notification, or an answer to something never asked
  try { out({ id: m.id, result: await answer(m.method, m.params) }) } catch (e) { out({ id: m.id, error: { code: e.code < 0 ? e.code : -32603, message: e.message } }) }
}
createInterface({ input: process.stdin }).on('line', hear).on('close', () => leave())
let leaving = false
async function leave() { if (leaving) return; leaving = true; await close().catch(() => {}); await swept; await job?.over; const w = await site?.catch(() => null); w?.h.close(); w?.h.closeAllConnections(); await w?.v.close().catch(() => {}); process.exit(0) }
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, leave)
process.stdout.on('error', leave)
