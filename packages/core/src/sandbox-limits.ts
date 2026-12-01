/**
 * Sandbox block constants without dependencies — imported by the in-frame
 * runtime (@bodash/sandbox) as well as by the Portal. See ./sandbox.ts.
 */

/** Block id of the generic catalog block that hosts sandbox blocks. */
export const SANDBOX_BLOCK = "sandbox"
/** Name of the input fed by the widget's `source`; every other input is `sources[name]`. */
export const MAIN_INPUT = "main"

export const SANDBOX_LIMITS = {
  /** Source code (TSX) of one version. */
  codeBytes: 64 * 1024,
  /** Compiled JavaScript of one version. */
  jsBytes: 256 * 1024,
  /** Compiled CSS (Tailwind utilities the code uses). */
  cssBytes: 64 * 1024,
  /** Versions that exist at once per block — delete unused ones to save more. */
  versionsPerBlock: 50,
  blocks: 100,
  /** JSON sent to one frame (all inputs together). */
  dataBytes: 2 * 1024 * 1024,
  /** Time to the first `rendered` message. */
  firstRenderMs: 3000,
  heartbeatMs: 1000,
  /** No heartbeat for this long → the frame is removed. */
  heartbeatTimeoutMs: 2500,
  /** A loop running this long inside one task throws (compiled-in guard). */
  loopGuardMs: 1000,
  /** Widest range a block may ask for through `portal.query`. */
  queryRangeDays: 90,
} as const

/** Modules a sandbox block may import; anything else fails to compile. */
export const SANDBOX_UI_COMPONENTS = ["avatar", "badge", "card", "chart", "progress", "scroll-area", "separator", "skeleton", "table", "tabs", "tooltip"] as const
export const SANDBOX_ALLOWED_IMPORTS = [
  "react",
  "react/jsx-runtime",
  "recharts",
  "@bodash/sandbox",
  "@bodash/ui/lib/utils",
  ...SANDBOX_UI_COMPONENTS.map((c) => `@bodash/ui/components/${c}`),
] as const
