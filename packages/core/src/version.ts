/**
 * Version of the HTTP API between the Portal and its clients (CLI, MCP). A
 * whole number, raised only for a breaking change; the CLI and MCP compare it
 * at start-up and fail with a clear message instead of odd 400s. Not the
 * release version (that is `BODASH_VERSION`).
 */
export const API_VERSION = 1
