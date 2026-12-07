/**
 * The `claude mcp add` command that connects Claude Code to an instance — one source for the CLI (`bodash init`)
 * and the Portal (Tokens, first-run). `-s user`: Claude Code's default scope is the directory the command is
 * typed in, so without it BoDash's tools would be missing in the user's own repositories.
 */
export function mcpAddCommand(o: { url: string; token?: string; pkg: string }): string {
  const env = `-e BODASH_URL=${o.url}` + (o.token ? ` -e BODASH_TOKEN=${o.token}` : "")
  return `claude mcp add -s user bodash ${env} -- npx -y ${o.pkg} mcp`
}
