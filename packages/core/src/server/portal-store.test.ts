import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { createFileStore } from "./store"
import { describeStoreContract } from "./store-contract"

describeStoreContract("files", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bodash-store-"))
  return createFileStore(() => dir)
})
