import { mountSandbox, type SandboxHandle, type SandboxStatus } from "../src/host"

/**
 * The parent page of the security tests (bundled by the test, runs in
 * Chromium). Mounts a frame with the real host code and records what the test
 * checks: statuses, the queries that reached the host, window messages, and
 * how long the parent's main thread stalled (requestAnimationFrame gaps).
 */

interface Log {
  statuses: SandboxStatus[]
  queries: { input: string; range: unknown }[]
  windowMessages: number
  maxGap: number
  frames: number
}

const log: Log = { statuses: [], queries: [], windowMessages: 0, maxGap: 0, frames: 0 }
let last = performance.now()
const tick = (t: number) => {
  log.maxGap = Math.max(log.maxGap, t - last)
  last = t
  log.frames++
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
// The host must ignore these; the test checks that nothing reacted to them.
window.addEventListener("message", () => log.windowMessages++)

let handle: SandboxHandle | undefined
const container = document.getElementById("c")!

function mountCase(opts: { html: string; inputs?: Record<string, unknown>; limits?: Record<string, number> }) {
  handle?.destroy()
  container.innerHTML = ""
  Object.assign(log, { statuses: [], queries: [], windowMessages: 0, maxGap: 0, frames: 0 })
  last = performance.now()
  handle = mountSandbox({
    container,
    srcdoc: opts.html,
    init: { props: {}, inputs: opts.inputs ?? { main: { rows: [{ id: 1 }], shape: "list" } }, theme: "light" },
    limits: opts.limits,
    onStatus: (s) => log.statuses.push(s),
    async onQuery(input, range) {
      log.queries.push({ input, range })
      const res = await fetch("/api/sandbox/query", { method: "POST", body: JSON.stringify({ input, range }) })
      const body = await res.json()
      if (!res.ok) throw new Error(body.errors.join("; "))
      return body
    },
  })
}

Object.assign(window, { mountCase, log, hasFrame: () => !!container.querySelector("iframe") })
