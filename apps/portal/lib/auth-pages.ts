import { SESSION_COOKIE, SESSION_TTL_MS, signSession, type SessionWho } from "@bodash/core/server"

/** What the sign-in flow shares: plain pages for its route handlers, a safe redirect target and the session cookie. */

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Only a path on this site ("/x", never "//host" or a scheme). */
export const safeNext = (n: string | null | undefined) => (n && /^\/(?![/\\])/.test(n) ? n : "/")

// Plain HTML (these work before and without the app), in the colours of the app's theme (`appearance` "paper",
// packages/ui/src/styles/paper.css). `light-dark` follows the system, or what was picked in the app (the script below).
const STYLE = `:root{color-scheme:light dark;--bg:light-dark(#f4f1ea,#14181f);--card:light-dark(#fbf9f4,#1b2028);--fg:light-dark(#14181f,#f4f1ea);--muted:light-dark(#6d675f,#b7b1a6);--line:light-dark(#14181f26,#f4f1ea24);--signal:light-dark(#c4501a,#e0763f);--err:light-dark(#b42318,#f97066)}
*{box-sizing:border-box}body{font:14px/1.5 "IBM Plex Sans",system-ui,sans-serif;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.25rem;min-height:100vh;margin:0;padding:1.5rem}
.logo{display:flex;align-items:center;gap:.6rem;font-size:1.1rem;font-weight:600}
main{width:min(22rem,100%);display:grid;gap:1rem;background:var(--card);border:1px solid var(--line);padding:1.75rem}main.wide{width:min(30rem,100%)}
h1{font-size:1.15rem;font-weight:600;margin:0;text-align:center}p{margin:0}a{color:inherit;text-underline-offset:3px}code{font-size:.9em}
button{font:inherit;font-weight:500;height:2.5rem;padding:0 1.25rem;border:1px solid var(--line);background:transparent;color:inherit;cursor:pointer}button.primary{background:var(--fg);color:var(--bg);border-color:var(--fg)}button:hover{opacity:.85}
button:focus-visible,a:focus-visible{outline:2px solid var(--signal);outline-offset:1px}
.row{display:flex;gap:.5rem}
.err{color:var(--err);border:1px solid color-mix(in srgb,var(--err) 40%,transparent);padding:.5rem .75rem}.muted{color:var(--muted);font-size:.85rem;text-align:center}`

const LOGO = `<div class="logo"><svg viewBox="0 0 26 26" width="28" height="28" aria-hidden="true"><rect width="26" height="26" fill="var(--fg)"/><path d="M4 4h9v18H4zM15 14h7v8h-7z" fill="var(--bg)"/><path d="M15 4h7v8h-7z" fill="var(--signal)"/></svg>BoDash</div>`

// next-themes keeps the choice made in the app under "theme".
const THEME = `<script>try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.style.colorScheme=t}catch(e){}</script>`

/** A whole document in this style. `body` is trusted HTML (build it with `esc`). */
export const authDocument = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · BoDash</title><style>${STYLE}</style>${THEME}</head><body>${LOGO}${body}</body></html>`

// `same-origin`, never `no-referrer`: with that a browser sends `Origin: null` on the form POST, which the Origin check
// refuses. Another site still learns nothing (an invitation link holds a secret in its path).
export const HEADERS = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "referrer-policy": "same-origin" }

/** A page of the sign-in flow. `body` is trusted HTML (build it with `esc`). */
export const shell = (title: string, body: string, status = 200) => new Response(authDocument(title, body), { status, headers: HEADERS })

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
