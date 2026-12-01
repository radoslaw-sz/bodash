import { link, mkdir, readdir, readFile, rm, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import {
  SANDBOX_LIMITS,
  SandboxAuthorSchema,
  SandboxBlockVersionSchema,
  SandboxLimitError,
  type SandboxBlockInput,
  type SandboxBlockStore,
  type SandboxBlockVersion,
  type SandboxCompiled,
} from "../sandbox"
import { dataDir, writeFileAtomic } from "./store"

/**
 * Sandbox blocks as files: `<dir>/<id>/v<N>.json`, one immutable file per
 * version. A new version is written to a temporary file and hard-linked to
 * `v<N>.json` — `link` fails when the name exists, so two processes can never
 * take the same number, and a reader never sees a half-written file. A
 * removed version leaves a tombstone (`{ deleted: true }`) so its number is
 * never handed out again. (Postgres: `UNIQUE(id, version)` + `deleted_at`.)
 */

const VERSION_FILE = /^v(\d+)\.json$/
const TombstoneSchema = z.object({ deleted: z.literal(true), deletedAt: z.string() })

let tmpCounter = 0

export function createFileSandboxBlockStore(dir: () => string = () => path.join(dataDir(), "blocks")): SandboxBlockStore {
  const blockDir = (id: string) => path.join(dir(), id)
  const file = (id: string, version: number) => path.join(blockDir(id), `v${version}.json`)

  async function numbers(id: string): Promise<number[]> {
    try {
      return (await readdir(blockDir(id)))
        .map((f) => VERSION_FILE.exec(f)?.[1])
        .filter((n): n is string => !!n)
        .map(Number)
        .sort((a, b) => a - b)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
      throw err
    }
  }

  async function read(id: string, version: number): Promise<SandboxBlockVersion | undefined> {
    let raw: string
    try {
      raw = await readFile(file(id, version), "utf8")
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined
      throw err
    }
    const json = JSON.parse(raw)
    if (TombstoneSchema.safeParse(json).success) return undefined
    return SandboxBlockVersionSchema.parse(json)
  }

  async function ids(): Promise<string[]> {
    try {
      return (await readdir(dir(), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
      throw err
    }
  }

  const versions = async (id: string) => (await Promise.all((await numbers(id)).map((n) => read(id, n)))).filter((v): v is SandboxBlockVersion => !!v)
  const latest = async (id: string) => {
    const ns = await numbers(id)
    for (let i = ns.length - 1; i >= 0; i--) {
      const v = await read(id, ns[i]!)
      if (v) return v
    }
    return undefined
  }

  return {
    async save(input: SandboxBlockInput, compiled: SandboxCompiled, author) {
      const existing = await versions(input.id)
      if (!existing.length && (await Promise.all((await ids()).map(latest))).filter(Boolean).length >= SANDBOX_LIMITS.blocks)
        throw new SandboxLimitError(`at most ${SANDBOX_LIMITS.blocks} sandbox blocks — delete one first`, "blocks")
      if (existing.length >= SANDBOX_LIMITS.versionsPerBlock)
        throw new SandboxLimitError(`block "${input.id}" has ${existing.length} versions (limit ${SANDBOX_LIMITS.versionsPerBlock}) — delete unused ones first`, "versions")
      await mkdir(blockDir(input.id), { recursive: true })
      const tmp = path.join(blockDir(input.id), `.tmp.${process.pid}.${++tmpCounter}`)
      try {
        for (let attempt = 0; attempt < 100; attempt++) {
          const ns = await numbers(input.id)
          const version = (ns.at(-1) ?? 0) + 1
          const saved: SandboxBlockVersion = SandboxBlockVersionSchema.parse({
            id: input.id,
            version,
            title: input.title,
            description: input.description,
            code: input.code,
            props: input.props,
            inputs: input.inputs,
            fieldRefs: input.fieldRefs,
            examples: input.examples,
            compiled,
            author: SandboxAuthorSchema.parse(author),
            createdAt: new Date().toISOString(),
          })
          await writeFile(tmp, JSON.stringify(saved, null, 2) + "\n")
          try {
            await link(tmp, file(input.id, version))
            return saved
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
          }
        }
        throw new Error(`could not allocate a version for "${input.id}"`)
      } finally {
        await unlink(tmp).catch(() => {})
      }
    },
    get: (id, version) => (version === undefined ? latest(id) : read(id, version)),
    async list() {
      return (await Promise.all((await ids()).map(latest))).filter((v): v is SandboxBlockVersion => !!v)
    },
    versions,
    async removeVersion(id, version) {
      if (!(await read(id, version))) return false
      await writeFileAtomic(file(id, version), JSON.stringify({ deleted: true, deletedAt: new Date().toISOString() }) + "\n")
      return true
    },
    async remove(id) {
      if (!(await numbers(id)).length) return false
      await rm(blockDir(id), { recursive: true, force: true })
      return true
    },
  }
}
