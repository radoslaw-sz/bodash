/**
 * Minimal HTTP client for the Portal API, shared by the MCP server and the
 * CLI. Uses only `fetch` — no Node APIs, no AI.
 */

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

export function createPortalClient(baseUrl: string = DEFAULT_PORTAL_URL) {
  const base = baseUrl.replace(/\/$/, "")

  async function request<T = unknown>(path: string, init?: RequestInit): Promise<PortalResponse<T>> {
    let res: Response
    try {
      res = await fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } })
    } catch {
      throw new PortalError(`DevPortal is not reachable at ${base}. Start it with \`pnpm dev\` in the devportal repo.`, 0, null)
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
    /** Rendered prompt text. Throws PortalError on failure. */
    async prompt(name: string, args?: Record<string, string | undefined>): Promise<string> {
      const res = await request<{ text?: string; error?: string }>(`/api/prompts/${encodeURIComponent(name)}${query(args)}`)
      if (!res.ok || typeof res.body.text !== "string") throw new PortalError(res.body.error ?? `prompt "${name}" failed (${res.status})`, res.status, res.body)
      return res.body.text
    },
  }
}

export type PortalClient = ReturnType<typeof createPortalClient>
