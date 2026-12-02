import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/**
 * The open-source code never imports `ee/` (ee/README.md): a build without
 * that directory must work. Scans every source file of the apps, packages
 * and the website.
 */

const SKIP = new Set(["node_modules", ".next", "dist", ".turbo", ".git", "coverage", "playwright-report"])
const SOURCE = /\.(?:[cm]?[jt]sx?)$/

/** Import specifiers that reach `ee/` (relative or absolute path through an `ee` folder, or the `@bodash/ee` package). */
export function eeImports(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)) {
    const spec = m[1]!
    if (spec === "@bodash/ee" || spec.startsWith("@bodash/ee/") || /(?:^|\/)ee(?:\/|$)/.test(spec)) out.push(spec)
  }
  return out
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) yield* walk(full)
    else if (SOURCE.test(name)) yield full
  }
}

describe("the open-source code does not depend on ee/", () => {
  it("detects imports of ee/", () => {
    expect(eeImports(`import x from "../../ee/sso"`)).toEqual(["../../ee/sso"])
    expect(eeImports(`import("@bodash/ee")`)).toEqual(["@bodash/ee"])
    expect(eeImports(`const y = require('../ee')`)).toEqual(["../ee"])
    expect(eeImports(`import { tree } from "tree-sitter"; import a from "./free/a"; import b from "see/b"`)).toEqual([])
  })

  it("holds for every source file", () => {
    const root = path.resolve(import.meta.dirname, "../../..")
    expect(existsSync(path.join(root, "pnpm-workspace.yaml"))).toBe(true)
    const offenders: string[] = []
    for (const top of ["apps", "packages", "website", "scripts"]) {
      const dir = path.join(root, top)
      if (!existsSync(dir)) continue
      for (const file of walk(dir)) {
        if (file.endsWith("boundary.test.ts")) continue
        const hits = eeImports(readFileSync(file, "utf8"))
        if (hits.length) offenders.push(`${path.relative(root, file)}: ${hits.join(", ")}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
