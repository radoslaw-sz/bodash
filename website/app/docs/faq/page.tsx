import type { Metadata } from "next"

import { C, H2, P, PageTitle } from "@/components/docs/prose"

export const metadata: Metadata = { title: "FAQ" }

const items: [string, React.ReactNode][] = [
  ["Does BoDash call an AI model?", "No. The Portal is a gateway. Your agent (Claude Code or another MCP client) does the thinking and sends validated specs."],
  ["Where do my API keys go?", <>Into Portal forms or <C>BODASH_CONNECTIONS</C>. Never through chat or MCP; agents see data, not keys.</>],
  ["Which integrations exist?", "GitHub (commits, pull requests with checks, workflow runs) and Vercel (projects, deployments). Others, such as AWS, GitLab and Jira, are planned."],
  ["Can it write to my systems?", "No. Connectors only read."],
  ["The agent can't find a block that fits.", "It writes a sandbox block. If that proves useful it can be promoted into the catalog through a pull request."],
  ["Which clients work?", "Claude Code through the plugin; Cursor and other MCP clients through bodash mcp (stdio)."],
  ["Is there a remote MCP endpoint?", "Not yet. MCP runs as a local process over the Portal's HTTP API."],
  ["What is paid?", "Nothing yet. The core is Apache 2.0; ee/ is reserved for future paid features."],
  ["Does it send telemetry?", "Only if you turn on BODASH_TELEMETRY=1: an anonymous daily ping."],
]

export default function Faq() {
  return (
    <>
      <PageTitle eyebrow="Docs">FAQ</PageTitle>
      {items.map(([q, a]) => (
        <div key={q}>
          <H2>{q}</H2>
          <P>{a}</P>
        </div>
      ))}
    </>
  )
}
