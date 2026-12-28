import { open, wait } from '../cdp.mjs'
import fs from 'node:fs'
const at = process.argv[2] ?? '', b = await open('about:blank', { w: 1360, h: 765 })
await b.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 765, deviceScaleFactor: 1, mobile: false })
await b.send('Page.navigate', { url: 'http://localhost:5191/' + at })
for (let i = 0; i < 80; i++) { await wait(300); if (await b.ev(`return document.querySelector('.app')?.dataset.stage==='map' && !!window.galaxy?.volume.ready`).catch(() => 0)) break }
await wait(5000)
console.log(await b.ev(`const out=[]; const walk=(e,d)=>{ if(d>3) return; const r=e.getBoundingClientRect(); if(r.width<4||r.height<4) return; const cls=typeof e.className==='string'?e.className:e.className?.baseVal; out.push('  '.repeat(d)+e.tagName.toLowerCase()+'.'+cls+' '+[r.x,r.y,r.width,r.height].map(Math.round).join(',')); [...e.children].slice(0,14).forEach(c=>walk(c,d+1)) }; walk(document.querySelector('.app'),0); return out.join('\\n')`))
const s = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(process.argv[3], Buffer.from(s.data, 'base64'))
await b.close()
