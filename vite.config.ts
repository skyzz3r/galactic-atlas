import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

let base = '/'

export default defineConfig({
  plugins: [
    react(),
    // The scene is a file of its own, which the page would only learn of once it has run the first: name it in the page, and both come together.
    { name: 'scene-early', configResolved: (c) => { base = c.base }, transformIndexHtml: { order: 'post', handler: (_, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /\/scene-.*js$/.test(f)).map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, fetchpriority: 'low', href: base + f } })) } },
  ],
  server: { port: 5180 },
  build: { target: 'es2022' },
})
