import { FrameMessageSchema, SANDBOX_LIMITS, type Range } from "@bodash/core/sandbox"

/**
 * The host side of a sandbox frame (no React, shared by the widget and the
 * security tests). It creates `<iframe sandbox="allow-scripts">` (opaque
 * origin), sends one MessagePort after the first load and from then on talks
 * only through it — `window` messages are never read. A second load means the
 * frame navigated away: the frame is removed and the port is not sent again.
 * A frame that does not render in time, stops its heartbeat or reports an
 * error is removed too, with a message for the user.
 */

export type SandboxStatus = { state: "loading" } | { state: "ready" } | { state: "failed"; message: string }

export interface SandboxHostOptions {
  container: HTMLElement
  /** The frame's document (default mode: opaque origin from srcdoc). */
  srcdoc?: string
  /** URL of the frame on a separate sandbox origin (BODASH_SANDBOX_ORIGIN), instead of srcdoc. */
  src?: string
  title?: string
  init: { props: Record<string, unknown>; inputs: Record<string, unknown>; theme: "light" | "dark" }
  /** Answers `portal.query` (the Portal checks the input and range again). */
  onQuery?: (input: string, range: Range) => Promise<unknown>
  onStatus?: (status: SandboxStatus) => void
  limits?: Partial<Pick<typeof SANDBOX_LIMITS, "firstRenderMs" | "heartbeatTimeoutMs" | "dataBytes">> & { loadMs?: number }
}

export interface SandboxHandle {
  setTheme(theme: "light" | "dark"): void
  destroy(): void
  readonly iframe: HTMLIFrameElement
}

const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

export function mountSandbox(opts: SandboxHostOptions): SandboxHandle {
  const limits = { ...SANDBOX_LIMITS, loadMs: 15_000, ...opts.limits }
  const iframe = document.createElement("iframe")
  iframe.setAttribute("sandbox", "allow-scripts")
  iframe.setAttribute("referrerpolicy", "no-referrer")
  iframe.setAttribute("loading", "eager")
  iframe.title = opts.title ?? "Sandbox block"
  iframe.style.cssText = "display:block;width:100%;height:120px;border:0;background:transparent;color-scheme:normal"

  let port: MessagePort | null = null
  let loads = 0
  let done = false
  let lastBeat = 0
  const timers: ReturnType<typeof setTimeout>[] = []
  let beat: ReturnType<typeof setInterval> | undefined

  const status = (s: SandboxStatus) => opts.onStatus?.(s)
  const teardown = () => {
    done = true
    timers.forEach(clearTimeout)
    if (beat) clearInterval(beat)
    port?.close()
    port = null
    iframe.removeAttribute("srcdoc")
    iframe.remove()
  }
  const fail = (message: string) => {
    if (done) return
    teardown()
    status({ state: "failed", message })
  }

  const dataSize = jsonBytes(opts.init.inputs)
  if (dataSize > limits.dataBytes) {
    done = true
    status({ state: "failed", message: `Data too large for this sandbox block (${mb(dataSize)}, limit ${mb(limits.dataBytes)})` })
    return { iframe, setTheme() {}, destroy() {} }
  }

  function onMessage(e: MessageEvent) {
    if (done) return
    const parsed = FrameMessageSchema.safeParse(e.data)
    if (!parsed.success) return
    const m = parsed.data
    switch (m.type) {
      case "heartbeat":
        lastBeat = Date.now()
        break
      case "rendered":
        lastBeat = Date.now()
        timers.forEach(clearTimeout)
        status({ state: "ready" })
        break
      case "error":
        fail(m.message)
        break
      case "resize":
        iframe.style.height = `${Math.max(40, Math.min(m.height, 4000))}px`
        break
      case "query": {
        const reply = (msg: Record<string, unknown>) => port?.postMessage({ type: "query-result", id: m.id, ...msg })
        if (!opts.onQuery) {
          reply({ ok: false, error: "queries are not available here" })
          break
        }
        opts.onQuery(m.input, m.range).then(
          (result) => {
            const size = jsonBytes(result)
            if (size > limits.dataBytes) reply({ ok: false, error: `result too large (${mb(size)}, limit ${mb(limits.dataBytes)})` })
            else reply({ ok: true, result })
          },
          (err: Error) => reply({ ok: false, error: err?.message ?? String(err) }),
        )
        break
      }
    }
  }

  iframe.addEventListener("load", () => {
    if (done) return
    loads++
    if (loads > 1) return fail("Block attempted navigation (the frame left its document)")
    const channel = new MessageChannel()
    port = channel.port1
    port.onmessage = onMessage
    iframe.contentWindow?.postMessage("bodash:port", "*", [channel.port2])
    port.postMessage({ type: "init", ...opts.init })
    lastBeat = Date.now()
    timers.forEach(clearTimeout)
    timers.push(setTimeout(() => fail(`Block did not render within ${limits.firstRenderMs / 1000} s`), limits.firstRenderMs))
    beat = setInterval(() => {
      if (Date.now() - lastBeat > limits.heartbeatTimeoutMs) fail(`Block stopped responding (no heartbeat for ${limits.heartbeatTimeoutMs / 1000} s)`)
    }, 250)
  })

  timers.push(setTimeout(() => fail(`Block did not load within ${limits.loadMs / 1000} s`), limits.loadMs))
  status({ state: "loading" })
  if (opts.src) iframe.src = opts.src
  else iframe.srcdoc = opts.srcdoc ?? ""
  opts.container.appendChild(iframe)

  return {
    iframe,
    setTheme(theme) {
      port?.postMessage({ type: "theme", theme })
    },
    destroy() {
      if (!done) teardown()
    },
  }
}
