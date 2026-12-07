/**
 * `bodash login` (docs/DEPLOY.md): the CLI listens on 127.0.0.1:<port> and opens `/cli/authorize?port&state&name`;
 * the admin clicks Authorize and BoDash sends a new API token back to that loopback address only (RFC 8252
 * loopback redirect). Pure: parsing and the callback address, tested without a server.
 */

export interface CliAuthorizeRequest {
  port: number
  state: string
  name: string
}

/** The request the CLI made, or why it is refused. Never a URL from the request: only a loopback port. */
export function parseCliAuthorize(params: URLSearchParams | FormData): CliAuthorizeRequest | { error: string } {
  const get = (k: string) => {
    const v = params.get(k)
    return typeof v === "string" ? v : ""
  }
  const port = Number(get("port"))
  if (!/^\d+$/.test(get("port")) || port < 1024 || port > 65535) return { error: "The link from `bodash login` is incomplete (port). Run it again." }
  const state = get("state")
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state)) return { error: "The link from `bodash login` is incomplete (state). Run it again." }
  const name = get("name").trim().replace(/[^\w.@-]+/g, "-").slice(0, 64) || "cli"
  return { port, state, name }
}

/** Where the answer goes: the CLI's loopback listener, nowhere else. A token goes there in a POSTed form (`cliCallbackForm`), so it stays out of the browser's history; a refusal is a plain redirect. */
export function cliCallback(r: CliAuthorizeRequest, answer: { token: string } | { error: "denied" } | { open: true }): string {
  const q = new URLSearchParams({ state: r.state })
  if ("token" in answer) q.set("token", answer.token)
  else if ("error" in answer) q.set("error", answer.error)
  else q.set("open", "1")
  return `http://127.0.0.1:${r.port}/callback?${q}`
}

/** A form POST from another site carries the browser's Origin: only this BoDash's own may create a token. */
export function sameOrigin(origin: string | null, requestUrl: string, forwardedHost?: string | null, forwardedProto?: string | null): boolean {
  if (!origin) return false
  const u = new URL(requestUrl)
  const host = forwardedHost?.split(",")[0]?.trim() || u.host
  const proto = forwardedProto?.split(",")[0]?.trim() || u.protocol.replace(":", "")
  return origin === `${proto}://${host}`
}

/** The callback without the answer: the form `cliCallback`'s token answer is POSTed to. */
export const cliCallbackAction = (r: CliAuthorizeRequest) => `http://127.0.0.1:${r.port}/callback`
