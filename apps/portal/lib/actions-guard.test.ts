import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Every server action is reachable by anyone who is signed in (the proxy cannot tell actions apart: their ids are
 * opaque hashes), so each one must start with `requireRole`. This keeps it so, and states the role each needs.
 */
const APP = path.join(import.meta.dirname, "..", "app")

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
}

const files = walk(APP).filter((f) => /\.(ts|tsx)$/.test(f) && /^\s*["']use server["']/.test(fs.readFileSync(f, "utf8").trimStart()))

/** The role each action needs at least; a new action must be added here on purpose. */
const EXPECTED: Record<string, Record<string, string>> = {
  "actions.ts": {
    saveCredentials: "admin",
    refreshView: "viewer",
    deleteConnection: "admin",
    setRepoConnection: "admin",
    skipOnboarding: "editor",
    loadDemoScan: "editor",
    deleteScan: "editor",
    addTemplateView: "editor",
    undoAddView: "editor",
    setViewScope: "editor",
    setDismissed: "editor",
    deleteView: "editor",
    pinCard: "editor",
    unpinCard: "editor",
    saveDashboardLayout: "editor",
    loadDimensionChoice: "viewer",
  },
  "settings/sign-in/actions.ts": {
    startGitHubApp: "admin",
    saveGitHubRules: "admin",
    setGitHubDisabled: "admin",
    removeGitHubOrg: "admin",
    removeGitHubApp: "admin",
    checkGitHubAccess: "admin",
    checkMembershipsNow: "admin",
  },
  // A person's own account: any role, and only ever `actor.id`.
  "account/actions.ts": {
    changeName: "viewer",
    changePassword: "viewer",
    signOutEverywhere: "viewer",
    linkGitHub: "viewer",
    proveWithGitHub: "viewer",
    unlinkIdentity: "viewer",
    setFirstPassword: "viewer",
  },
}

/** The exported functions of a file with the text of their body (up to the next export or the end). */
function actionsOf(src: string): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = []
  const re = /export (?:async )?function (\w+)\s*\(/g
  const starts = [...src.matchAll(re)]
  starts.forEach((m, i) => out.push({ name: m[1]!, body: src.slice(m.index!, starts[i + 1]?.index ?? src.length) }))
  return out
}

describe("server actions", () => {
  it("are found", () => expect(files.length).toBeGreaterThan(0))

  for (const file of files) {
    const rel = path.relative(APP, file)
    const src = fs.readFileSync(file, "utf8")
    for (const { name, body } of actionsOf(src)) {
      it(`${rel} › ${name} starts with requireRole`, () => {
        const first = body.slice(body.indexOf("{", body.indexOf(")")) + 1).trimStart()
        // Within the first two statements (denyDemo() may come first in a legacy action).
        const head = first.split("\n").slice(0, 3).join("\n")
        expect(head, `${name} must call requireRole(...) first`).toMatch(/requireRole\(|currentActor\(/)
        const expected = EXPECTED[rel]?.[name]
        if (expected) expect(head).toContain(`requireRole("${expected}")`)
        else if (EXPECTED[rel]) throw new Error(`${name} is not in the EXPECTED list of ${rel}: say which role it needs`)
      })
    }
  }
})

describe("routes the proxy leaves public", () => {
  // /login and /invite/* are public (no session yet); a route there that asked who is acting would get a different answer
  // from the proxy's, so none may call currentActor / requireRole / writerOf.
  for (const dir of ["login", "invite", "auth"]) {
    for (const file of walk(path.join(APP, dir)).filter((f) => /\.(ts|tsx)$/.test(f))) {
      it(`${path.relative(APP, file)} does not depend on the actor`, () => {
        expect(fs.readFileSync(file, "utf8")).not.toMatch(/\b(currentActor|requireRole|writerOf)\b/)
      })
    }
  }
})
