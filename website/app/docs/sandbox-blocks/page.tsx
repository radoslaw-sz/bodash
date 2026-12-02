import type { Metadata } from "next"

import { C, Code, H2, Note, P, PageTitle, Table, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Sandbox blocks" }

export default function SandboxBlocks() {
  return (
    <>
      <PageTitle eyebrow="Docs">Sandbox blocks</PageTitle>
      <P>
        For what no catalog block can show, the agent writes a block. The Portal compiles it at
        save time (imports only from a fixed list, a time guard in every loop, Tailwind classes
        compiled against the theme) and stores an immutable version. It renders in an iframe and
        receives rows, never credentials.
      </P>
      <Code>{`{ "id": "graph", "block": "sandbox",
  "source":  { "connector": "github", "resource": "commits", "range": { "last": "14d" } },
  "sources": { "deploys": { "connector": "vercel", "resource": "deployments", "range": { "last": "14d" } } },
  "props": { "blockId": "ref-graph", "version": 2, "props": { "maxCommits": 20 } } }`}</Code>
      <H2>How it works</H2>
      <UL>
        <li>The agent fetches <C>build-sandbox-block</C> and saves code with <C>save_sandbox_block</C>.</li>
        <li>A block declares <C>inputs</C>; <C>source</C> feeds <C>main</C>, <C>sources[name]</C> the rest.</li>
        <li>A widget pins a version. Versions are append-only; one in use cannot be deleted.</li>
        <li>Inside, <C>usePortal().query</C> re-reads one of the widget&apos;s own inputs with a range of at most 90 days.</li>
      </UL>
      <H2>Limits</H2>
      <Table
        head={["What", "Limit"]}
        rows={[
          ["Source / compiled JS / compiled CSS", "64 KB / 256 KB / 64 KB"],
          ["Data sent to one frame", "2 MB"],
          ["First render", "3 s"],
          ["Loop in one task", "1 s (compiled-in guard)"],
          ["No heartbeat", "2.5 s, then the frame is removed"],
          ["Versions per block / blocks", "50 / 100"],
        ]}
      />
      <H2>Promotion</H2>
      <P>
        A sandbox block that proved itself can become a catalog block: ask the agent for{" "}
        <C>build-block</C>, which produces a pull request. Once it ships, widgets pinned to the
        promoted version switch automatically and keep their origin.
      </P>
      <Note>
        Isolation details and the tested attack list are on the Security page. For production, set{" "}
        <C>BODASH_SANDBOX_ORIGIN</C>.
      </Note>
    </>
  )
}
