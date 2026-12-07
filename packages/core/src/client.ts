/**
 * Minimal HTTP client for the Portal API, shared by the MCP server and the
 * CLI. Uses only `fetch` — no Node APIs, no AI.
 */

import { API_VERSION } from "./version"

export const DEFAULT_PORTAL_URL = "http://localhost:3000"

export class PortalError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message)
  }
}

export interface PortalResponse<T = unknown> {
  ok: boolean
  status: number
  body: T
}

/**
 * `token` is an API token (`bdsh_…`, created in the Portal › Tokens); the
 * caller reads it from `BODASH_TOKEN`. Without it a Portal that has auth on
 * answers 401, which this client turns into a message that says what to do.
 */
export function createPortalClient(baseUrl: string = DEFAULT_PORTAL_URL, opts: { token?: string } = {}) {
  const base = baseUrl.replace(/\/$/, "")
  const auth: Record<string, string> = opts.token ? { authorization: `Bearer ${opts.token}` } : {}

  async function request<T = unknown>(path: string, init?: RequestInit): Promise<PortalResponse<T>> {
    let res: Response
    try {
      res = await fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", ...auth, ...init?.headers } })
    } catch {
      throw new PortalError(`BoDash is not reachable at ${base}. Is it running? (\`docker compose up -d\` in ~/.bodash — or wherever \`bodash init\` put it —, or \`pnpm dev\` in the bodash repo)`, 0, null)
    }
    if (res.status === 401 && !res.redirected) {
      throw new PortalError(
        opts.token
          ? `BoDash rejected the token (invalid or revoked). Sign in again: \`npx @bodash-app/cli login ${base}\`.`
          : `BoDash needs an API token. Sign in once on this computer: \`npx @bodash-app/cli login ${base}\` (or set BODASH_TOKEN to a token from BoDash › API tokens).`,
        401,
        null,
      )
    }
    const body = res.status === 204 ? ("ok" as T) : ((await res.json().catch(() => ({}))) as T)
    return { ok: res.ok, status: res.status, body }
  }

  const query = (args?: Record<string, string | undefined>) => {
    const entries = Object.entries(args ?? {}).filter((e): e is [string, string] => e[1] !== undefined && e[1] !== "")
    return entries.length ? `?${new URLSearchParams(entries)}` : ""
  }

  return {
    baseUrl: base,
    request,
    get: <T = unknown>(path: string) => request<T>(path),
    post: <T = unknown>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) }),
    put: <T = unknown>(path: string, body: unknown) => request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
    del: <T = unknown>(path: string) => request<T>(path, { method: "DELETE" }),
    query,
    /**
     * Fails with a clear message when the Portal speaks another API version
     * (old CLI/MCP against a newer instance or the reverse). A Portal too old to
     * answer /api/version is let through: nothing to compare with.
     */
    async checkCompatible(): Promise<void> {
      const res = await request<{ apiVersion?: number }>("/api/version")
      const theirs = res.body?.apiVersion
      if (!res.ok || typeof theirs !== "number" || theirs === API_VERSION) return
      throw new PortalError(
        theirs > API_VERSION
          ? `This client is older than BoDash (API ${API_VERSION} vs ${theirs}). Use the newest client: \`npx @bodash-app/cli@latest\`.`
          : `This client is newer than BoDash (API ${API_VERSION} vs ${theirs}). Upgrade the instance (\`bodash upgrade\`) or pin the client to the instance's version: \`npx @bodash-app/cli@<version>\`.`,
        0,
        null,
      )
    },
    /** Rendered prompt text. Throws PortalError on failure. */
    async prompt(name: string, args?: Record<string, string | undefined>): Promise<string> {
      const res = await request<{ text?: string; error?: string }>(`/api/prompts/${encodeURIComponent(name)}${query(args)}`)
      if (!res.ok || typeof res.body.text !== "string") throw new PortalError(res.body.error ?? `prompt "${name}" failed (${res.status})`, res.status, res.body)
      return res.body.text
    },
  }
}

export type PortalClient = ReturnType<typeof createPortalClient>
