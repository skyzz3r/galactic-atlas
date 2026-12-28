// node drive.mjs sheet out.jpg cols width "t t t…" [n]  |  still out.jpg "t" [n]  |  roll name a b fps n crf  |  js "code"
import { open, wait } from '../cdp.mjs'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const sharp = createRequire('C:/Users/notsk/OneDrive/Documents/SWGalaxyMap/node_modules/')('sharp')
const [cmd, ...a] = process.argv.slice(2), b = await open('about:blank', { w: 1920, h: 1080 }), log = []
b.on((m) => { if (m.method === 'Runtime.exceptionThrown') log.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.push(m.params.args.map((x) => x.value ?? x.description).join(' ').slice(0, 900)) })
await b.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
await b.send('Page.navigate', { url: 'http://localhost:5188/' }); const t0 = Date.now()
let up = false; for (let i = 0; i < 240 && !up; i++) { await wait(250); up = await b.ev('return !!window.film').catch(() => false); if (log.some((l) => /Error/.test(l)) && !up && i > 40) break }
console.log(up ? `ready in ${((Date.now() - t0) / 1000).toFixed(1)} s` : 'NOT READY')
try {
  if (up && cmd === 'sheet') { const [f, cols, w, ts, n] = a, T = ts.trim().split(/\s+/).map(Number), C = +cols, w1 = +w, h1 = Math.round(w1 * 9 / 16), c = []
    for (const [i, t] of T.entries()) c.push({ input: Buffer.from(await b.ev(`return film.still(${t},${n ?? 6},1/90,${w1})`), 'base64'), left: (i % C) * w1, top: ((i / C) | 0) * h1 }, { input: Buffer.from(`<svg width="70" height="22"><rect width="70" height="22" fill="#000a"/><text x="5" y="16" fill="#ff0" font-size="14" font-family="Arial">${t}</text></svg>`), left: (i % C) * w1, top: ((i / C) | 0) * h1 })
    await sharp({ create: { width: w1 * C, height: h1 * Math.ceil(T.length / C), channels: 3, background: '#000' } }).composite(c).jpeg({ quality: 84 }).toFile(f) }
  if (up && cmd === 'still') fs.writeFileSync(a[0], Buffer.from(await b.ev(`return film.still(${a[1]},${a[2] ?? 12},1/90,1920,.92)`), 'base64'))
  if (up && cmd === 'roll') { const run = b.ev(`return film.roll('${a[0]}',${a[1]},${a[2]},${a[3]},${a[4] === 'auto' ? 'film.n' : `()=>${a[4]}`},.6,${a[5] ?? 15})`); console.log(await run) }
  if (up && cmd === 'js') console.log(JSON.stringify(await b.ev(a[0])))
} catch (e) { console.log('FAILED', e.message.slice(0, 1500)) }
if (log.length) console.log([...new Set(log)].slice(0, 6).join('\n').slice(0, 3500))
await b.close()
