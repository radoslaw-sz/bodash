import { DEFAULT_TOKEN_SCOPES, effectiveScopes } from "@bodash/core/server"
import { authorize, getAuthConfig, getTokenStore, requestInfo, type PortalActor } from "@/lib/auth"
import { cliCallback, cliCallbackAction, parseCliAuthorize, sameOrigin, type CliAuthorizeRequest } from "@/lib/cli-authorize"

/**
 * `bodash login`: authorize the CLI on a computer to use this BoDash (lib/cli-authorize.ts). A route, not a page:
 * it works before the first scan too (the first-run screen replaces every page), and it sets its own headers —
 * a page with a button that creates a token must never be framed. The proxy already requires the admin session.
 */
export const dynamic = "force-dynamic"

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  // Never framed (next.config.ts adds `frame-ancestors 'none'` to this path's CSP too).
  "x-frame-options": "DENY",
  // Not no-referrer: with it a browser sends \`Origin: null\` on the form POST, which the Origin check refuses.
  "referrer-policy": "same-origin",
}
const STYLE = `:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}
main{width:min(30rem,90vw);display:grid;gap:.9rem}h1{font-size:1.25rem;margin:0}p{margin:0}code{font-size:.9em}.muted{opacity:.7;font-size:.9rem}
.row{display:flex;gap:.5rem}button{font:inherit;padding:.6rem .9rem;border-radius:.5rem;border:1px solid #8884;cursor:pointer;background:transparent;color:inherit}
button.primary{background:#2563eb;color:#fff;border-color:#2563eb}.err{color:#c2410c}`

const html = (body: string, status = 200) =>
  new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize the CLI · BoDash</title><style>${STYLE}</style></head><body><main>${body}</main></body></html>`, {
    status,
    headers: HEADERS,
  })

const fail = (message: string, status = 400) => html(`<h1>BoDash</h1><p class="err" role="alert">${esc(message)}</p>`, status)
const redirect = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } })

/** The token a person's CLI gets: the usual scopes, never more than their role allows. The instance password's get them all. */
function scopesFor(actor: PortalActor) {
  return actor.kind === "user" && actor.role !== "break-glass" ? effectiveScopes(actor.role, DEFAULT_TOKEN_SCOPES) : DEFAULT_TOKEN_SCOPES
}
const who = (a: PortalActor) => (a.kind === "user" ? `${a.name} (${a.role})` : "the instance password")

const hidden = (r: CliAuthorizeRequest) =>
  `<input type="hidden" name="port" value="${r.port}"><input type="hidden" name="state" value="${esc(r.state)}"><input type="hidden" name="name" value="${esc(r.name)}">`

export async function GET(req: Request) {
  const r = parseCliAuthorize(new URL(req.url).searchParams)
  if ("error" in r) return fail(r.error)
  // Without auth the API takes no token: the CLI keeps only the address.
  if (!getAuthConfig().enabled) return redirect(cliCallback(r, { open: true }))
  if (!getTokenStore()) return fail("API tokens are stored in Postgres: set BODASH_DATABASE_URL. Until then create no token for the CLI.", 503)
  const d = await authorize(requestInfo(req))
  if (!d.ok) return fail(d.message, d.status)
  return html(`<h1>Authorize the BoDash CLI?</h1>
<p>The CLI on <strong>${esc(r.name)}</strong> gets an API token for this BoDash, acting as <strong>${esc(who(d.actor))}</strong>, with the scopes <code>${scopesFor(d.actor).join("</code>, <code>")}</code>.
It keeps the token in its own configuration file on that computer, never in Claude Code's settings.</p>
<p class="muted">Only continue if you just ran <code>bodash login</code> yourself. You can revoke the token any time under API tokens.</p>
<form method="post" action="/cli/authorize" class="row">${hidden(r)}
<button class="primary" name="decision" value="allow" autofocus>Authorize</button><button name="decision" value="deny">Cancel</button></form>`)
}

export async function POST(req: Request) {
  // SameSite=Lax already keeps the session cookie off another site's POST; the Origin check says so explicitly.
  if (!sameOrigin(req.headers.get("origin"), req.url, req.headers.get("x-forwarded-host"), req.headers.get("x-forwarded-proto")))
    return fail("This request did not come from BoDash itself.", 403)
  const form = await req.formData().catch(() => null)
  if (!form) return fail("Bad request.")
  const r = parseCliAuthorize(form)
  if ("error" in r) return fail(r.error)
  if (form.get("decision") !== "allow") return redirect(cliCallback(r, { error: "denied" }))
  if (!getAuthConfig().enabled) return redirect(cliCallback(r, { open: true }))
  const tokens = getTokenStore()
  if (!tokens) return fail("API tokens are stored in Postgres: set BODASH_DATABASE_URL.", 503)
  const d = await authorize(requestInfo(req))
  if (!d.ok) return fail(d.message, d.status)
  const { secret } = await tokens.create(`${r.name}-cli`, scopesFor(d.actor), { userId: d.actor.kind === "user" ? (d.actor.id ?? undefined) : undefined })
  // POSTed to the CLI, so the token never lands in the browser's history or a log of URLs.
  return html(`<h1>Sending the token to the CLI…</h1>
<form id="f" method="post" action="${cliCallbackAction(r)}"><input type="hidden" name="state" value="${esc(r.state)}"><input type="hidden" name="token" value="${esc(secret)}">
<p class="muted">If nothing happens, <button class="primary">continue</button>.</p></form>
<script>document.getElementById("f").submit()</script>`)
}
