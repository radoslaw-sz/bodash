import { cache } from "react"
import { can } from "./actor"
import { isDemo } from "./demo"

/**
 * What the pages offer the person looking at them: controls they could not use are not shown. This is only about what
 * is offered — every server action and API route checks the role itself. Without sign-in (development) everything is
 * offered; the public demo offers nothing. Worked out once per request.
 */
export const canEdit = cache(async () => !isDemo() && (await can("editor")))
export const canAdmin = cache(async () => !isDemo() && (await can("admin")))
