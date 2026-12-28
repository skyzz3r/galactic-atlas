/**
 * Wookieepedia intro paragraphs.
 *
 * Fandom does not run the TextExtracts extension, so there is no `prop=extracts`
 * to ask for a plain-text intro — that endpoint returns "Unrecognized value for
 * parameter prop". What does work is `action=parse&section=0`, which renders the
 * lead section to HTML; the first real paragraph is pulled out of that here.
 *
 * `origin=*` is required and sufficient: Fandom answers with
 * `Access-Control-Allow-Origin: *`, so this runs straight from the browser with
 * no proxy and no key.
 *
 * Every answer — including "no such page" — is cached in IndexedDB, so a world
 * is fetched once ever and reopening it is instant and offline.
 */
import { get, set } from './store.ts'

export type Intro = {
  text: string
  url: string
  title: string
  /** True when the page genuinely does not exist, so we stop re-asking. */
  missing?: boolean
}

const KEY = (name: string) => `wookiee:${name}`
const mem = new Map<string, Intro>()
const inflight = new Map<string, Promise<Intro>>()

const API = 'https://starwars.fandom.com/api.php'
const PAGE = (t: string) => `https://starwars.fandom.com/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`

/**
 * Reduce the rendered lead section to one paragraph of prose.
 *
 * Everything above the first substantial <p> is chrome — hatnotes, maintenance
 * banners, the infobox, and the {{Top}} template — so paragraphs are scanned
 * until one is long enough to be an actual definition. Citation markers and
 * the audio-pronunciation spans are stripped; they render as bare "[1]" noise.
 */
export function extractIntro(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('sup, .reference, table, .mw-editsection, style, script, audio').forEach((n) => n.remove())
  for (const p of Array.from(doc.querySelectorAll('p'))) {
    if (p.closest('.infobox, aside, .notice, .dablink, .hatnote')) continue
    const t = (p.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (t.length > 80) return t
  }
  // Some stub worlds genuinely have a one-line lead; take the best we saw.
  const first = doc.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim()
  return first || ''
}

async function fetchIntro(name: string): Promise<Intro> {
  const u = new URL(API)
  u.search = new URLSearchParams({
    action: 'parse',
    page: name,
    prop: 'text',
    section: '0',
    format: 'json',
    redirects: '1',
    origin: '*',
  }).toString()

  const r = await fetch(u)
  if (!r.ok) throw new Error(`Wookieepedia HTTP ${r.status}`)
  const j = await r.json()
  if (j.error) return { text: '', url: PAGE(name), title: name, missing: true }

  const title: string = j.parse?.title ?? name
  const text = extractIntro(j.parse?.text?.['*'] ?? '')
  return { text, url: PAGE(title), title, missing: !text }
}

/**
 * Intro for one world. Memory → IndexedDB → network, and concurrent callers for
 * the same world share one request (clicking around fast must not fan out).
 */
export function intro(name: string): Promise<Intro> {
  const hit = mem.get(name)
  if (hit) return Promise.resolve(hit)
  const busy = inflight.get(name)
  if (busy) return busy

  const p = (async () => {
    try {
      const cached = await get<Intro>(KEY(name))
      if (cached) {
        mem.set(name, cached)
        return cached
      }
    } catch {
      // Cache unavailable (private mode). Fall through and just fetch.
    }
    const got = await fetchIntro(name)
    mem.set(name, got)
    set(KEY(name), got).catch(() => {})
    return got
  })()

  inflight.set(name, p)
  p.finally(() => inflight.delete(name)).catch(() => {}) // the caller handles the failure
  return p
}

/** True when this world's intro is already in memory — lets the UI skip its
 *  loading state entirely on a revisit instead of flashing a spinner. */
export const cached = (name: string) => mem.has(name)
