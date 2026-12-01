import { createHash } from "node:crypto"
import { SANDBOX_ALLOWED_IMPORTS, SANDBOX_LIMITS, type SandboxCompiled } from "@bodash/core/sandbox"
import { parse } from "acorn"
import { build, type Message, type Plugin } from "esbuild"
import MagicString from "magic-string"
import { compile as compileCss } from "tailwindcss"

/**
 * Compiles a sandbox block when it is saved (server side, never per render):
 * TSX → one script for the frame. Imports outside the allowed list fail here;
 * allowed ones resolve to the modules the frame runtime provides. Every loop
 * gets a guard call that stops it after `loopGuardMs` of continuous work. The
 * Tailwind classes the code uses are compiled to the block's own CSS.
 */

export type CompileResult = { ok: true; compiled: SandboxCompiled } | { ok: false; errors: string[] }

const ALLOWED = new Set<string>(SANDBOX_ALLOWED_IMPORTS)
const GUARD = "__bodash_g"
const GLOBAL = "__bodashBlock"
const bytes = (s: string) => Buffer.byteLength(s, "utf8")

const shims: Plugin = {
  name: "bodash-sandbox-imports",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point") return undefined
      if (ALLOWED.has(args.path)) return { path: args.path, namespace: "bodash" }
      return { errors: [{ text: `import "${args.path}" is not allowed in a sandbox block (allowed: ${SANDBOX_ALLOWED_IMPORTS.join(", ")})` }] }
    })
    b.onLoad({ filter: /.*/, namespace: "bodash" }, (args) => ({ contents: `module.exports = __bodash.modules[${JSON.stringify(args.path)}]`, loader: "js" }))
  },
}

const formatMessage = (m: Message) => (m.location ? `block.tsx:${m.location.line}:${m.location.column + 1}: ${m.text}` : m.text)

type Node = { type: string; start: number; end: number; body?: Node; [k: string]: unknown }
const LOOPS = new Set(["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"])

/** Inserts `__bodash_g()` at the start of every loop body. */
function guardLoops(js: string): string {
  const ast = parse(js, { ecmaVersion: "latest", sourceType: "script" }) as unknown as Node
  const out = new MagicString(js)
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return
    if (Array.isArray(node)) return node.forEach(visit)
    const n = node as Node
    if (typeof n.type !== "string") return
    if (LOOPS.has(n.type) && n.body) {
      if (n.body.type === "BlockStatement") out.appendLeft(n.body.start + 1, `${GUARD}();`)
      else {
        out.appendLeft(n.body.start, `{${GUARD}();`)
        out.appendRight(n.body.end, "}")
      }
    }
    for (const [k, v] of Object.entries(n)) if (k !== "type" && k !== "start" && k !== "end" && v && typeof v === "object") visit(v)
  }
  visit(ast)
  return out.toString()
}

/** Class candidates in the source: every token between quotes / whitespace; Tailwind ignores what is not a class. */
function candidates(code: string): string[] {
  const out = new Set<string>()
  for (const raw of code.split(/[\s"'`]+/)) {
    if (!raw) continue
    out.add(raw)
    const trimmed = raw.replace(/^[{}();,<>=&|?:!+]+|[{}();,<>=&|?:!+]+$/g, "")
    if (trimmed) out.add(trimmed)
  }
  return [...out]
}

export async function compileSandboxBlock(code: string, opts: { blockCssInput: string }): Promise<CompileResult> {
  if (bytes(code) > SANDBOX_LIMITS.codeBytes) return { ok: false, errors: [`code is ${Math.ceil(bytes(code) / 1024)} KB (limit ${SANDBOX_LIMITS.codeBytes / 1024} KB)`] }
  if (/__bodash/.test(code)) return { ok: false, errors: ["identifiers starting with __bodash are reserved"] }
  if (!/\bexport\s+default\b|\bas\s+default\b/.test(code)) return { ok: false, errors: ["the block needs a default export: `export default function Block({ props, inputs, theme }) { … }`"] }

  let bundled: string
  try {
    const result = await build({
      stdin: { contents: code, loader: "tsx", sourcefile: "block.tsx" },
      bundle: true,
      write: false,
      format: "iife",
      globalName: GLOBAL,
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      minifyWhitespace: true,
      minifySyntax: true,
      legalComments: "none",
      charset: "utf8",
      logLevel: "silent",
      plugins: [shims],
    })
    bundled = result.outputFiles[0]!.text
  } catch (err) {
    const errors = (err as { errors?: Message[] }).errors
    return { ok: false, errors: errors?.length ? errors.map(formatMessage) : [(err as Error).message] }
  }

  let guarded: string
  try {
    guarded = guardLoops(bundled)
  } catch (err) {
    return { ok: false, errors: [`could not instrument the compiled code: ${(err as Error).message}`] }
  }
  const js = `(()=>{var ${GUARD}=__bodash.guard;\n${guarded}\n__bodash.define(${GLOBAL}&&${GLOBAL}.default)})();`
  if (/<\/script|<!--/i.test(js)) return { ok: false, errors: ["the code must not contain '</script' or '<!--' (also inside strings)"] }
  if (js.includes("\r")) return { ok: false, errors: ["the compiled code contains a carriage return"] }
  if (bytes(js) > SANDBOX_LIMITS.jsBytes) return { ok: false, errors: [`compiled code is ${Math.ceil(bytes(js) / 1024)} KB (limit ${SANDBOX_LIMITS.jsBytes / 1024} KB)`] }

  let css: string
  try {
    const compiler = await compileCss(opts.blockCssInput, {
      loadStylesheet: async (id) => {
        throw new Error(`@import "${id}" is not available`)
      },
    })
    css = compiler.build(candidates(code))
  } catch (err) {
    return { ok: false, errors: [`CSS: ${(err as Error).message}`] }
  }
  if (/<\/style/i.test(css)) return { ok: false, errors: ["the CSS must not contain '</style'"] }
  if (bytes(css) > SANDBOX_LIMITS.cssBytes) return { ok: false, errors: [`compiled CSS is ${Math.ceil(bytes(css) / 1024)} KB (limit ${SANDBOX_LIMITS.cssBytes / 1024} KB)`] }

  return { ok: true, compiled: { js, css, sha256: createHash("sha256").update(js, "utf8").digest("base64") } }
}
