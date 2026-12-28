// Asks the page that is already open one question, without reloading it.
const l = await (await fetch(`http://127.0.0.1:${process.env.CDP}/json`)).json(), p = l.find((x) => x.type === 'page' && x.url.includes('5188')); if (!p) { console.log('no page', l.map((x) => x.type + ' ' + x.url)); process.exit() }
const w = new WebSocket(p.webSocketDebuggerUrl), stop = setTimeout(() => { console.log('page does not answer'); process.exit() }, 9000)
w.onopen = () => w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: process.argv[2], awaitPromise: true, returnByValue: true } }))
w.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(JSON.stringify(d.result?.result?.value ?? d)); clearTimeout(stop); process.exit() } }
