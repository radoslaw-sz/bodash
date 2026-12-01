import { MAIN_INPUT, SANDBOX_LIMITS } from "@bodash/core/sandbox-limits"
import * as avatar from "@bodash/ui/components/avatar"
import * as badge from "@bodash/ui/components/badge"
import * as card from "@bodash/ui/components/card"
import * as chart from "@bodash/ui/components/chart"
import * as progress from "@bodash/ui/components/progress"
import * as scrollArea from "@bodash/ui/components/scroll-area"
import * as separator from "@bodash/ui/components/separator"
import * as skeleton from "@bodash/ui/components/skeleton"
import * as table from "@bodash/ui/components/table"
import * as tabs from "@bodash/ui/components/tabs"
import * as tooltip from "@bodash/ui/components/tooltip"
import * as utils from "@bodash/ui/lib/utils"
import * as React from "react"
import * as jsxRuntime from "react/jsx-runtime"
import { createRoot, type Root } from "react-dom/client"
import * as recharts from "recharts"
import * as sdk from "./sdk"

/**
 * The sandbox runtime: loaded by every sandbox frame before the block's own
 * script. It provides the modules a block may import, the loop guard the
 * compiler inserts into every loop, cancels navigation of the frame, and
 * talks to the host only through the MessagePort the host sends after load.
 */

type Message = { type: string; [k: string]: unknown }

// Captured before any block code runs: a block cannot patch these to escape.
const preventDefault = Event.prototype.preventDefault
const postToPort = MessagePort.prototype.postMessage
const now = performance.now.bind(performance)
const setTimer = setTimeout

let port: MessagePort | null = null
let failed: string | null = null
const post = (m: Message) => {
  if (port) postToPort.call(port, m)
}
/** Reports the first error (also one from before the port arrived); the host then removes the frame. */
const fail = (message: string) => {
  if (failed) return
  failed = message.slice(0, 2000) || "Error"
  post({ type: "error", message: failed })
}

// ── Navigation: the frame never leaves its document ────────────────────────
// Navigation API (Chromium 102+): cancels location changes, link clicks and
// meta refresh before any request. The host also removes a frame that loads
// a second document, for browsers without it.
const navigation = (window as unknown as { navigation?: EventTarget }).navigation
navigation?.addEventListener("navigate", (e) => {
  preventDefault.call(e)
  fail("Block attempted navigation")
})

// ── Loop guard ─────────────────────────────────────────────────────────────
let taskStart = 0
let calls = 0
let tripped = false
function guard() {
  if (tripped) throw new Error(`Block stopped: a loop ran longer than ${SANDBOX_LIMITS.loopGuardMs} ms`)
  if ((++calls & 1023) !== 0) return
  const t = now()
  if (!taskStart) {
    taskStart = t
    // Runs after the current task ends; a loop that never ends never lets it run.
    setTimer(() => (taskStart = 0), 0)
    return
  }
  if (t - taskStart > SANDBOX_LIMITS.loopGuardMs) {
    tripped = true
    fail(`Block stopped: a loop ran longer than ${SANDBOX_LIMITS.loopGuardMs} ms`)
    throw new Error(`Block stopped: a loop ran longer than ${SANDBOX_LIMITS.loopGuardMs} ms`)
  }
}

// ── Modules ────────────────────────────────────────────────────────────────
const modules: Record<string, unknown> = Object.freeze({
  react: React,
  "react/jsx-runtime": jsxRuntime,
  recharts,
  "@bodash/sandbox": sdk,
  "@bodash/ui/lib/utils": utils,
  "@bodash/ui/components/avatar": avatar,
  "@bodash/ui/components/badge": badge,
  "@bodash/ui/components/card": card,
  "@bodash/ui/components/chart": chart,
  "@bodash/ui/components/progress": progress,
  "@bodash/ui/components/scroll-area": scrollArea,
  "@bodash/ui/components/separator": separator,
  "@bodash/ui/components/skeleton": skeleton,
  "@bodash/ui/components/table": table,
  "@bodash/ui/components/tabs": tabs,
  "@bodash/ui/components/tooltip": tooltip,
})

type BlockComponent = React.ComponentType<sdk.BlockProps>
let Block: BlockComponent | null = null
let defined = false

Object.defineProperty(window, "__bodash", {
  value: Object.freeze({
    modules,
    guard,
    define(component: unknown) {
      if (defined) return
      defined = true
      if (typeof component !== "function") fail("The block has no default export (a React component)")
      else Block = component as BlockComponent
    },
  }),
  writable: false,
  configurable: false,
})

// ── Rendering ──────────────────────────────────────────────────────────────
interface State {
  props: Record<string, unknown>
  inputs: Record<string, sdk.Input>
  theme: sdk.Theme
}
let state: State | null = null
let root: Root | null = null
let nextQuery = 1
const pending = new Map<number, { resolve: (v: sdk.Input) => void; reject: (e: Error) => void }>()

const portal = (theme: sdk.Theme): sdk.Portal => ({
  theme,
  query(input, { range }) {
    return new Promise((resolve, reject) => {
      const id = nextQuery++
      pending.set(id, { resolve, reject })
      post({ type: "query", id, input: String(input ?? MAIN_INPUT), range })
    })
  },
})

class Boundary extends React.Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    fail(error?.message || String(error))
  }
  render() {
    return this.state.error ? null : this.props.children
  }
}

function Rendered({ children }: { children: React.ReactNode }) {
  React.useEffect(() => post({ type: "rendered" }), [])
  return children
}

function render() {
  if (!state || !Block || failed) return
  document.documentElement.classList.toggle("dark", state.theme === "dark")
  root ??= createRoot(document.getElementById("root")!)
  const B = Block
  root.render(
    <Boundary>
      <sdk.PortalContext.Provider value={portal(state.theme)}>
        <Rendered>
          <B props={state.props} inputs={state.inputs} theme={state.theme} />
        </Rendered>
      </sdk.PortalContext.Provider>
    </Boundary>,
  )
}

function onHostMessage(e: MessageEvent) {
  const m = e.data as Message
  if (!m || typeof m !== "object") return
  if (m.type === "init") {
    state = { props: (m.props as State["props"]) ?? {}, inputs: (m.inputs as State["inputs"]) ?? {}, theme: m.theme === "dark" ? "dark" : "light" }
    if (!Block && !failed) fail("The block has no default export (a React component)")
    render()
  } else if (m.type === "theme" && state) {
    state = { ...state, theme: m.theme === "dark" ? "dark" : "light" }
    render()
  } else if (m.type === "query-result") {
    const p = pending.get(m.id as number)
    if (!p) return
    pending.delete(m.id as number)
    if (m.ok) p.resolve(m.result as sdk.Input)
    else p.reject(new Error(String(m.error ?? "query failed")))
  }
}

// The host sends one MessagePort after the frame loaded; everything else goes through it.
window.addEventListener("message", (e) => {
  if (port || e.source !== window.parent || e.data !== "bodash:port" || !e.ports[0]) return
  port = e.ports[0]
  port.onmessage = onHostMessage
  setInterval(() => post({ type: "heartbeat" }), SANDBOX_LIMITS.heartbeatMs)
  post({ type: "heartbeat" })
  if (failed) post({ type: "error", message: failed })
  new ResizeObserver(() => post({ type: "resize", height: Math.ceil(document.documentElement.scrollHeight) })).observe(document.body)
})

window.addEventListener("error", (e) => fail(e.message || "Script error"))
window.addEventListener("unhandledrejection", (e) => fail(`Unhandled rejection: ${(e.reason as Error)?.message ?? String(e.reason)}`))
