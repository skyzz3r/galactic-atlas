// The site's own interface, piece by piece, on nothing: node layers.mjs home|hoth|route|search
import { open, wait } from '../cdp.mjs'
import fs from 'node:fs'
const D = 'C:/Users/notsk/AppData/Local/Temp/claude/s/403276640663/scratchpad/film/ui/'
const JOB = { home: ['', 3], hoth: ['#world/hoth', 3], route: ['#route/corellian-run', 3], search: ['', 6] }, job = process.argv[2], [at, k] = JOB[job]
const b = await open('about:blank', { w: 1360, h: 765 })
await b.send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 765, deviceScaleFactor: k, mobile: false })
await b.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
await b.send('Page.navigate', { url: 'http://localhost:5191/' + at })
for (let i = 0; i < 120; i++) { await wait(300); if (await b.ev(`return document.querySelector('.app')?.dataset.stage==='map' && !!window.galaxy?.volume.ready`).catch(() => 0)) break }
await wait(job === 'home' || job === 'search' ? 4500 : 9000)
await b.ev(`const s=document.createElement('style'); s.textContent='html,body,.app,.chrome{background:transparent!important} .app *{visibility:hidden!important;backdrop-filter:none!important} [data-cap],[data-cap] *{visibility:visible!important} *,*::before,*::after{animation-play-state:paused!important;caret-color:transparent!important}'; document.head.append(s); window.galaxy.running=false`)
const rects = {}
async function cap(name, sels, pad = 26, only = sels) {
  const r = await b.ev(`const old=[...document.querySelectorAll('[data-cap]')], box=[1e9,1e9,-1e9,-1e9]; for(const s of ${JSON.stringify(only)}) document.querySelectorAll(s).forEach(e=>e.setAttribute('data-cap','')); for(const s of ${JSON.stringify(sels)}) document.querySelectorAll(s).forEach(e=>{const r=e.getBoundingClientRect(); if(!r.width) return; box[0]=Math.min(box[0],r.left);box[1]=Math.min(box[1],r.top);box[2]=Math.max(box[2],r.right);box[3]=Math.max(box[3],r.bottom)}); old.filter(e=>![].concat(...${JSON.stringify(only)}.map(s=>[...document.querySelectorAll(s)])).includes(e)).forEach(e=>e.removeAttribute('data-cap')); return box`)
  const x = Math.max(0, r[0] - pad), y = Math.max(0, r[1] - pad), w = Math.min(1360, r[2] + pad) - x, h = Math.min(765, r[3] + pad) - y
  if (!(w > 0)) return console.log(name, 'nothing there')
  const s = await b.send('Page.captureScreenshot', { format: 'webp', quality: 96, clip: { x, y, width: w, height: h, scale: 1 }, captureBeyondViewport: false })
  fs.writeFileSync(D + name + '.webp', Buffer.from(s.data, 'base64')); rects[name] = [x, y, w, h].map((v) => +v.toFixed(2)); console.log(name, rects[name].join(' '), (s.data.length * .75 / 1024 | 0) + ' KB')
}
if (job === 'home') { await cap('home-left', ['.wing.left']); await cap('home-right', ['.wing.right']); await cap('home-ruler', ['.console .ruler'], 6); await cap('home-deck', ['.console .deck']); await cap('home-hud', ['svg.hud'], 0); await cap('home-mark', ['button.mark'], 14); await cap('home-nav', ['header nav'], 12) }
if (job === 'hoth' || job === 'route') { await cap(job + '-left', ['.wing.left']); await cap(job + '-right', ['.wing.right']) }
if (job === 'search') {
  await b.ev(`document.querySelector('.search').setAttribute('data-cap',''); await new Promise(r=>setTimeout(r,200)); document.querySelector('.search input').focus()`)
  const text = 'Hoth'
  for (let i = 0; i <= text.length; i++) {
    if (i) await b.send('Input.insertText', { text: text[i - 1] })
    await wait(700)
    await cap('search-' + i, ['.search', '.search .hits[data-open=true]'], 26, ['.search'])
    rects['input-' + i] = await b.ev(`const e=document.querySelector('.search input'), r=e.getBoundingClientRect(), c=document.createElement('canvas').getContext('2d'), s=getComputedStyle(e); c.font=s.font; return [r.left+parseFloat(s.paddingLeft)+c.measureText(e.value).width, r.top, r.width, r.height]`)
  }
  await cap('deck', ['.console .deck'])
}
fs.writeFileSync(D + job + '.json', JSON.stringify(rects)); await b.close()
