import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { configPath, emptyConfig, parseConfig, type CliConfig } from "./config-files"

/** Reads the CLI configuration; a missing or broken file is an empty one (a broken one is said once). */
export function readConfig(log?: (m: string) => void): CliConfig {
  const file = configPath()
  if (!existsSync(file)) return emptyConfig()
  try {
    return parseConfig(readFileSync(file, "utf8"))
  } catch (e) {
    log?.(`! ignoring ${file}: ${(e as Error).message}`)
    return emptyConfig()
  }
}

/** Writes it readable by this user only (it holds API tokens), replacing the file in one step. */
export function writeConfig(cfg: CliConfig): string {
  const file = configPath()
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, file)
  return file
}
