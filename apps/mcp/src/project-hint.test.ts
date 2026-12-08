import { mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { projectHint } from "./project-hint"

describe("projectHint", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bodash-project-"))
  writeFileSync(path.join(dir, "bodash.ext.json"), JSON.stringify({ namespace: "calm-otter", sdk: "^1" }))

  it("names the project for a connector in its namespace", () => {
    expect(projectHint("build-connector", { id: "calm-otter.jira" }, dir)).toContain(`\`${dir}\``)
  })
  it("says nothing for another namespace, a built-in id, another prompt, or no project", () => {
    expect(projectHint("build-connector", { id: "acme.jira" }, dir)).toBeUndefined()
    expect(projectHint("build-connector", { id: "jira" }, dir)).toBeUndefined()
    expect(projectHint("create-view", { id: "calm-otter.jira" }, dir)).toBeUndefined()
    expect(projectHint("build-connector", { id: "calm-otter.jira" }, undefined)).toBeUndefined()
    expect(projectHint("build-connector", { id: "calm-otter.jira" }, path.join(dir, "missing"))).toBeUndefined()
  })
})
