/** Where the bytes of a file go. Nobody has to wait for one call before making the next: each takes its place at once. Data handed over must not be changed afterwards. */
export type Sink = {
  write(data: Uint8Array): Promise<void> | void
  /** Overwrite bytes already written, e.g. a size in a header. */
  patch(at: number, data: Uint8Array): Promise<void> | void
  close(): Promise<Blob | null>
  abort(): Promise<void>
}

type Bytes = Uint8Array<ArrayBuffer>
const SIZE = 4 << 20

/** Joins small writes to pieces of about four megabytes. */
function batch(send: (data: Bytes) => Promise<void> | void) {
  let buf = new Uint8Array(SIZE), n = 0
  // The piece may still be on its way when the next bytes come, so those go into a new one.
  const flush = () => { if (!n) return; const part = buf.subarray(0, n); buf = new Uint8Array(SIZE); n = 0; return send(part) }
  const write = (data: Uint8Array) => {
    if (n + data.length <= SIZE) { buf.set(data, n); n += data.length; return }
    const before = flush()
    if (data.length < SIZE) { buf.set(data); n = data.length; return before }
    const own = send(data as Bytes)
    return before ? Promise.all([before, own]).then(() => {}) : own
  }
  return { write, flush }
}

/** Keeps the file as many Blobs, which the browser can move out of memory. */
export function memory(type: string): Sink {
  let parts: Blob[] = []
  const patches: [number, Bytes][] = [], b = batch((data) => { parts.push(new Blob([data])) })
  return {
    write: b.write,
    patch(at, data) { patches.push([at, data.slice()]) },
    async close() {
      b.flush()
      let file = new Blob(parts, { type })
      // A Blob cannot be written into, but one can be made of the parts before and after.
      for (const [at, data] of patches) file = new Blob([file.slice(0, at), data, file.slice(at + data.length)], { type })
      return file
    },
    async abort() { parts = [] },
  }
}

/** Straight into a file the user has chosen. Until it is closed, the browser leaves an older file of that name alone. */
export async function disk(handle: FileSystemFileHandle): Promise<Sink> {
  const file = await handle.createWritable()
  let end = 0
  // Always with a position: a patch moves the place where the next write would go.
  const b = batch((data) => { const position = end; end += data.length; return file.write({ type: 'write', position, data }) })
  return {
    write: b.write,
    async patch(position, data) { await Promise.all([b.flush(), file.write({ type: 'write', position, data: data as Bytes })]) },
    async close() { await b.flush(); await file.close(); return null },
    abort: () => file.abort(),
  }
}

/** A folder for single pictures. Given up halfway, it is left without them. */
export async function folder(dir: FileSystemDirectoryHandle): Promise<{ file(name: string, data: Uint8Array): Promise<void>; close(): Promise<null>; abort(): Promise<void> }> {
  const names: string[] = [], under = new Set<Promise<void>>()
  let over = false
  const put = async (name: string, data: Uint8Array) => {
    names.push(name)
    const f = await (await dir.getFileHandle(name, { create: true })).createWritable()
    await f.write(data as Bytes); await f.close()
  }
  return {
    async file(name, data) { if (over) return; const p = put(name, data); under.add(p); try { await p } finally { under.delete(p) } },
    close: async () => null,
    // Pictures still being written would turn up after the rest was cleared away.
    async abort() { over = true; await Promise.allSettled(under); for (const n of names) await dir.removeEntry(n).catch(() => {}) },
  }
}
