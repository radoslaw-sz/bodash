/**
 * The SDK's own version (semver, independent of the BoDash release). Raised
 * by the rules of semver: a major for anything an extension could notice
 * breaking, a minor for additions. `bodash.ext.json` asks for a range
 * (`"sdk": "^1"`); the Portal compares it with this at start-up and switches
 * an extension off, with a message, when it does not fit.
 */
export const SDK_VERSION = "1.2.0"

const PART = /^(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/

const wild = (s: string | undefined) => s === undefined || s === "x" || s === "*"

function parseVersion(v: string): [number, number, number] {
  const m = v.trim().match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) throw new Error(`"${v}" is not a version (major.minor.patch)`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

const cmp = (a: number[], b: number[]) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!

/**
 * Does `version` satisfy `range`? The forms an extension needs: `*`, `1`, `1.x`,
 * `1.2`, exact `1.2.3`, `^1`, `^1.2`, `^1.2.3`, `~1.2`, `~1.2.3`, `>=1.2.3`.
 * Throws on anything else (a typo must not read as "compatible").
 */
export function sdkSatisfies(range: string, version: string = SDK_VERSION): boolean {
  const r = range.trim()
  if (r === "" || r === "*") return true
  const m = r.match(/^(\^|~|>=)?\s*(.+)$/)
  const op = m?.[1] ?? ""
  const part = m?.[2]?.match(PART)
  if (!part) throw new Error(`"${range}" is not a version range (use e.g. ^1, ~1.2, >=1.2.3, 1.x)`)
  const v = parseVersion(version)
  const major = Number(part[1])
  const minorGiven = !wild(part[2])
  const patchGiven = minorGiven && !wild(part[3])
  const minor = minorGiven ? Number(part[2]) : 0
  const patch = patchGiven ? Number(part[3]) : 0
  const low = [major, minor, patch]
  if (op === ">=") return cmp(v, low) >= 0
  if (op === "") {
    if (patchGiven) return cmp(v, low) === 0
    return v[0] === major && (!minorGiven || v[1] === minor)
  }
  if (cmp(v, low) < 0) return false
  if (op === "~") return minorGiven ? v[0] === major && v[1] === minor : v[0] === major
  // ^: the leftmost non-zero part is fixed
  if (major > 0 || !minorGiven) return v[0] === major
  if (minor > 0 || !patchGiven) return v[0] === 0 && v[1] === minor
  return v[0] === 0 && v[1] === 0 && v[2] === patch
}

/**
 * Can this BoDash run a bundle built with SDK `builtWith`? The bundle carries its own copy of the
 * SDK, so it may produce what that version knows: same major, and not newer than this one.
 * `true`, or the reason it cannot.
 */
export function builtWithFits(builtWith: string, version: string = SDK_VERSION): true | string {
  let b: [number, number, number]
  try {
    b = parseVersion(builtWith)
  } catch {
    return `"builtWith" is not a version: "${builtWith}"`
  }
  const v = parseVersion(version)
  if (b[0] !== v[0]) return `built with SDK ${builtWith}, this BoDash has SDK ${version} (another major): rebuild it against SDK ${v[0]}`
  if (cmp(b, v) > 0) return `built with SDK ${builtWith}, newer than this BoDash's SDK ${version}: upgrade BoDash (\`bodash upgrade\`) or build with an older SDK`
  return true
}
