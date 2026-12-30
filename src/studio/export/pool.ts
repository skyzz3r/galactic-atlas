import type { Job } from './work.ts'

type Task = { job: Job; done(data: Uint8Array): void; fail(e: Error): void }

/** Encodes frames on several workers and hands them back in order. */
export class Pool {
  private size: number
  private idle: Worker[] = []
  private all = new Map<Worker, Task | null>()
  private waiting: Task[] = []
  private last: Promise<unknown> = Promise.resolve()
  constructor(size = Math.max(2, Math.min(8, navigator.hardwareConcurrency - 2))) { this.size = size }

  /** How many are being worked on or waiting. */
  get busy() { return this.waiting.length + this.all.size - this.idle.length }

  /** Resolves with the encoded frame, never before the frames asked for earlier. Transfers `pixels.buffer`. */
  run(job: Job): Promise<Uint8Array> {
    const own = new Promise<Uint8Array>((done, fail) => { this.waiting.push({ job, done, fail }) })
    // One that failed does not hold up the rest.
    const turn = Promise.allSettled([this.last, own]).then(() => own)
    this.last = turn
    this.next()
    return turn
  }

  private next() {
    while (this.waiting.length) {
      const w = this.idle.pop() ?? (this.all.size < this.size ? this.hire() : null)
      if (!w) return
      const task = this.waiting.shift()!
      try { w.postMessage(task.job, [task.job.pixels.buffer]); this.all.set(w, task) }
      // Pixels that were given away before.
      catch (e) { this.idle.push(w); task.fail(e as Error) }
    }
  }

  private hire() {
    const w = new Worker(new URL('./work.ts', import.meta.url), { type: 'module' })
    this.all.set(w, null)
    w.onmessage = ({ data }: MessageEvent<{ data?: Uint8Array; error?: string }>) => {
      const task = this.all.get(w)
      this.all.set(w, null); this.idle.push(w)
      if (data.data) task?.done(data.data); else task?.fail(new Error(data.error))
      this.next()
    }
    // It did not load, or ran out of memory. The next frame gets a new one.
    w.onerror = (e) => { const task = this.all.get(w); this.all.delete(w); w.terminate(); task?.fail(new Error(e.message || 'worker failed')); this.next() }
    return w
  }

  close() {
    const tasks = [...this.all.values(), ...this.waiting]
    for (const w of this.all.keys()) w.terminate()
    this.all.clear(); this.idle = []; this.waiting = []
    for (const t of tasks) t?.fail(new Error('closed'))
  }
}
