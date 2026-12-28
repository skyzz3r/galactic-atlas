/** Raw template hits → the plate's real symbols, with the stable ids trace/read/*.txt refers to. */
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
const R=fileURLToPath(new URL('../../trace/',import.meta.url))
const M=JSON.parse(fs.readFileSync(R+'markers.json'))
const inset=(m)=>(m.px<1300&&m.py>3630)||(m.px>4180&&m.py>3950)
const grey=(m)=>Math.max(...m.rgb)<95&&Math.max(...m.rgb)-Math.min(...m.rgb)<14
let k=M.filter(m=>!inset(m)&&!grey(m)).filter(m=>{
  const badge=m.kind==='ring'&&m.r>=14&&m.white>=0.18
  if(m.kind==='ring'){ if(badge){m.kind='badge';return true}
    if(badge)return false
    return m.score>=165||(m.dev<7&&m.on>=0.7) }
  if(m.r<7)return false
  return m.kind==='diamond'?m.on>=0.8&&m.score>=205:m.on>=0.96&&m.score>=200 })
// one badge per number disc
k=k.filter((m,i)=>m.kind!=='badge'||!k.some((n,j)=>j!==i&&n.kind==='badge'&&Math.hypot(n.px-m.px,n.py-m.py)<16&&(n.score>m.score||(n.score===m.score&&j<i))))
// no world ring inside a badge
k=k.filter(m=>m.kind==='badge'||!k.some(n=>n.kind==='badge'&&Math.hypot(n.px-m.px,n.py-m.py)<13))
k=k.filter((m)=>m.kind!=='ring'||!k.some(n=>(n.kind==='square'||n.kind==='diamond')&&Math.hypot(n.px-m.px,n.py-m.py)<6))
k.forEach((m,i)=>m.id=i)
fs.writeFileSync(R+'symbols.json',JSON.stringify(k))
const c={};k.forEach(m=>c[m.kind]=(c[m.kind]||0)+1);console.log(k.length,c)
