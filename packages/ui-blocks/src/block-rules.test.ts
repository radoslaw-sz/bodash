import path from "node:path"
import { fileURLToPath } from "node:url"
import { ESLint } from "eslint"
import { describe, expect, it } from "vitest"

/**
 * The lint boundary for catalog blocks (../block-rules.js): code under
 * src/blocks renders on the Portal's server, so anything beyond rendering
 * must fail `pnpm lint`. Each snippet is linted as if it were a block file.
 */

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const eslint = new ESLint({ cwd })
const lint = async (code: string, file = "src/blocks/probe.block.tsx") => {
  const [result] = await eslint.lintText(code, { filePath: path.join(cwd, file) })
  return result!.messages.map((m) => `${m.ruleId}: ${m.message}`)
}

const ok = `import { useState } from "react"
import { z } from "zod"
import type { BlockFieldRef } from "@bodash/core"
import { cn } from "@bodash/ui/lib/utils"
import { Tooltip } from "@bodash/ui/components/tooltip"
import { defineBlock } from "../define"
import { useInputQuery } from "../use-input-query"
import { HeatmapView } from "./heatmap-view"
import { statBlock } from "./stat.block"
export const refs: BlockFieldRef[] = []
export function X() { const [n] = useState(0); return <Tooltip><span className={cn("a")}>{n}</span></Tooltip> }
`

describe("catalog block lint rules", () => {
  it("accept a block that only renders", async () => {
    expect(await lint(ok)).toEqual([])
  })

  it.each([
    ["a module outside the allowlist", `import fs from "node:fs"`, "bodash/block-imports"],
    ["an npm package outside the allowlist", `import axios from "axios"`, "bodash/block-imports"],
    ["the sandbox runtime", `import { usePortal } from "@bodash/sandbox"`, "bodash/block-imports"],
    ["the server side of core", `import { createFileStore } from "@bodash/core/server"`, "bodash/block-imports"],
    ["values from core", `import { SANDBOX_LIMITS } from "@bodash/core"`, "bodash/block-imports"],
    ["a re-export from elsewhere", `export * from "../../../apps/portal/lib/store"`, "bodash/block-imports"],
    ["a value from a \"use client\" view", `import { HeatmapView, RANGES } from "./heatmap-view"`, "bodash/block-imports"],
    ["fetch", `export const f = () => fetch("https://example.com")`, "no-restricted-globals"],
    ["process.env", `export const t = process.env.GITHUB_TOKEN`, "no-restricted-globals"],
    ["globalThis", `export const g = globalThis`, "no-restricted-globals"],
    ["window", `export const w = window.location.href`, "no-restricted-globals"],
    ["require", `export const m = require("fs")`, "no-restricted-globals"],
    ["eval", `export const e = eval("1")`, "no-eval"],
    ["new Function", `export const f = new Function("return 1")`, "no-new-func"],
    ["dynamic import()", `export const m = () => import("node:fs")`, "no-restricted-syntax"],
    ["import.meta", `export const u = import.meta.url`, "no-restricted-syntax"],
    ["dangerouslySetInnerHTML", `export const X = (p: { h: string }) => <div dangerouslySetInnerHTML={{ __html: p.h }} />`, "no-restricted-syntax"],
  ])("refuse %s", async (_, code, rule) => {
    const messages = await lint(code)
    expect(messages.some((m) => m.startsWith(`${rule}:`)), messages.join("\n")).toBe(true)
  })

  it("apply to block files only (the sandbox host is exempt)", async () => {
    const messages = await lint(`import { mountSandbox } from "@bodash/sandbox/host"`, "src/blocks/sandbox-frame.tsx")
    expect(messages.filter((m) => m.startsWith("bodash/"))).toEqual([])
  })
})
