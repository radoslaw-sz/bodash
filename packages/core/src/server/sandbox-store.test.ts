import { mkdtemp, readdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { SandboxBlockInputSchema } from "../sandbox"
import { createFileSandboxBlockStore } from "./sandbox-store"
import { describeSandboxBlockStoreContract } from "./store-contract"

let dirForTest = ""
beforeEach(async () => {
  dirForTest = await mkdtemp(path.join(tmpdir(), "bodash-blocks-"))
})

describeSandboxBlockStoreContract(async () => createFileSandboxBlockStore(() => dirForTest))

it("leaves no temporary files after concurrent saves", async () => {
  const store = createFileSandboxBlockStore(() => dirForTest)
  const input = SandboxBlockInputSchema.parse({ id: "x", title: "X", description: "d", code: "export default () => null", examples: [{ name: "e" }] })
  await Promise.all(Array.from({ length: 8 }, () => store.save(input, { js: "x", css: "", sha256: "h" }, {})))
  expect((await readdir(path.join(dirForTest, "x"))).filter((f) => f.startsWith(".tmp"))).toEqual([])
})
