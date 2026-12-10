import { SESSION_COOKIE, SESSION_TTL_MS, signSession, type SessionWho } from "@bodash/core/server"

/** What the login and invitation pages share: the page shell, a safe redirect target and the session cookie. */

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Only a path on this site ("/x", never "//host" or a scheme). */
export const safeNext = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : "/")

const STYLE = `:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}form,main{width:min(22rem,90vw);display:grid;gap:.75rem}
h1{font-size:1.25rem;margin:0}label{display:grid;gap:.25rem;font-size:.9rem}input,button{font:inherit;padding:.6rem .75rem;border-radius:.5rem;border:1px solid #8884}button{cursor:pointer;background:#2563eb;color:#fff;border-color:#2563eb}
p{margin:0}.btn{display:block;text-align:center;text-decoration:none;padding:.6rem .75rem;border-radius:.5rem;background:#24292f;color:#fff;border:1px solid #8884}.or{text-align:center;opacity:.6;font-size:.85rem}.err{color:#c2410c}.muted{opacity:.7;font-size:.9rem}a{color:inherit}input[readonly]{opacity:.7}`

// `same-origin`, never `no-referrer`: with that a browser sends `Origin: null` on the form POST, which the Origin check
// refuses. Another site still learns nothing (an invitation link holds a secret in its path).
export const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin" }

/** A page of the sign-in flow. `body` is trusted HTML (build it with `esc`). */
export const shell = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · BoDash</title><style>${STYLE}</style></head><body>${body}</body></html>`,
    { status, headers: HEADERS },
  )

/** The session cookie: what a sign-in sets, and what replaces it when a person ends their other sessions. `Secure` on https. */
export function sessionCookie(headers: Headers, secret: string, who: SessionWho, protocol = "http") {
  return {
    name: SESSION_COOKIE,
    value: signSession(secret, who),
    options: { path: "/", httpOnly: true, sameSite: "lax" as const, maxAge: SESSION_TTL_MS / 1000, secure: (headers.get("x-forwarded-proto") ?? protocol) === "https" },
  }
}

/** Signed in: the session cookie, then a redirect. */
export function signedIn(req: Request, secret: string, next: string, who: SessionWho) {
  const { name, value, options } = sessionCookie(req.headers, secret, who, new URL(req.url).protocol.replace(":", ""))
  const cookie = `${name}=${value}; Path=${options.path}; HttpOnly; SameSite=Lax; Max-Age=${options.maxAge}${options.secure ? "; Secure" : ""}`
  return new Response(null, { status: 303, headers: { location: next, "set-cookie": cookie, "cache-control": "no-store", "referrer-policy": "no-referrer" } })
}
