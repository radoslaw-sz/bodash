/**
 * The sign-in forms post to a route handler, which sends the browser back to the page: this short-lived cookie carries
 * what went wrong (and what was typed, except passwords) without putting it in the address.
 */
export const FLASH_COOKIE = "bodash_flash"

export interface Flash {
  error: string
  name?: string
  email?: string
}

/** Back to `path` with something to say. */
export function backWith(path: string, flash: Flash, query = "") {
  const value = Buffer.from(JSON.stringify(flash)).toString("base64url")
  return new Response(null, {
    status: 303,
    headers: { location: path + query, "set-cookie": `${FLASH_COOKIE}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=15`, "cache-control": "no-store" },
  })
}

export function readFlash(value: string | undefined): Flash | undefined {
  if (!value) return undefined
  try {
    const flash = JSON.parse(Buffer.from(value, "base64url").toString()) as Flash
    return typeof flash.error === "string" ? flash : undefined
  } catch {
    return undefined
  }
}
