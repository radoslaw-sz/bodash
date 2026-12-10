import { SESSION_COOKIE, SESSION_TTL_MS, signSession, type SessionWho } from "@bodash/core/server"

/** What the login and invitation pages share: the page shell, a safe redirect target and the session cookie. */

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Only a path on this site ("/x", never "//host" or a scheme). */
export const safeNext = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : "/")

const STYLE = `:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form,main{width:min(22rem,90vw);display:grid;gap:.75rem}
h1{font-size:1.25rem;margin:0}label{display:grid;gap:.25rem;font-size:.9rem}input,button{font:inherit;padding:.6rem .75rem;border-radius:.5rem;border:1px solid #8884}button{cursor:pointer;background:#2563eb;color:#fff;border-color:#2563eb}
p{margin:0}.err{color:#c2410c}.muted{opacity:.7;font-size:.9rem}a{color:inherit}input[readonly]{opacity:.7}`

export const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "no-referrer" }

/** A page of the sign-in flow. `body` is trusted HTML (build it with `esc`). */
export const shell = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · BoDash</title><style>${STYLE}</style></head><body>${body}</body></html>`,
    { status, headers: HEADERS },
  )

/** The session cookie a successful sign-in sets (`Secure` on https), then a redirect. */
export function signedIn(req: Request, secret: string, next: string, who: SessionWho) {
  const secure = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https"
  const cookie = `${SESSION_COOKIE}=${signSession(secret, who)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure ? "; Secure" : ""}`
  return new Response(null, { status: 303, headers: { location: next, "set-cookie": cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
}
