import type { Metadata } from "next"

import { Code, H2, P, PageTitle, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Quickstart" }

export default function Quickstart() {
  return (
    <>
      <PageTitle eyebrow="Docs">Quickstart</PageTitle>
      <P>You need Docker and Node 20.9+.</P>
      <H2>1. Install</H2>
      <Code>{`npx @bodash-app/cli init`}</Code>
      <P>
        Writes <code>docker-compose.yml</code> and a <code>.env</code> with generated secrets,
        starts BoDash and Postgres, creates a first API token and prints the command that
        connects Claude Code. Open http://localhost:3000 and sign in with the admin password from{" "}
        <code>.env</code>.
      </P>
      <H2>2. Connect Claude Code</H2>
      <Code>{`/plugin marketplace add radoslaw-sz/bodash
/plugin install bodash@bodash`}</Code>
      <P>
        Set <code>BODASH_URL</code> and <code>BODASH_TOKEN</code> (Portal › Tokens). Without the
        plugin, use <code>claude mcp add</code> with <code>npx -y @bodash-app/cli mcp</code>. Cursor and
        other MCP clients use the same server.
      </P>
      <H2>3. Scan and ask</H2>
      <P>In Claude Code:</P>
      <Code>{`Scan this repo for BoDash.`}</Code>
      <P>
        The agent reports progress live in the browser. Add your provider token (GitHub, GitLab, Vercel, …) in the
        Portal form (never in chat), then ask:
      </P>
      <UL>
        <li>Show open pull requests older than 3 days, grouped by author.</li>
        <li>Commits per day on main for the last 30 days, as a bar chart.</li>
      </UL>
      <P>Pin the cards you want to the dashboard from the view page, or ask the agent to.</P>
      <H2>Several instances</H2>
      <P>
        Register one MCP entry per instance (local and production), each with its own URL and
        token. Upgrades, backups and configuration: see the CLI reference and Security pages.
      </P>
    </>
  )
}
