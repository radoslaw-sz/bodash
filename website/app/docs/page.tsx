import type { Metadata } from "next"
import Link from "next/link"

import { C, H2, P, PageTitle, UL } from "@/components/docs/prose"
import { docsNav } from "@/lib/docs-nav"

export const metadata: Metadata = { title: "Docs" }

export default function DocsHome() {
  return (
    <>
      <PageTitle eyebrow="Docs">BoDash documentation</PageTitle>
      <P>
        BoDash is a self-hosted developer dashboard that you configure by talking to Claude Code
        (or any MCP client). The agent scans your repository, proposes integrations and builds
        views from a fixed set of blocks. The Portal shows them to your whole team.
      </P>
      <H2>The one rule</H2>
      <P>
        The Portal never calls an AI model. It is a gateway: it holds your connections, fetches
        data, validates what the agent sends and renders it. Credentials are entered in Portal
        forms, never through the agent.
      </P>
      <H2>Terms</H2>
      <UL>
        <li><strong>Integration / connection</strong>: a provider (GitHub) and an account with credentials.</li>
        <li><strong>Repository</strong>: a resource found by discovery.</li>
        <li><strong>View</strong>: a list of widgets. A widget is a <C>block</C>, a <C>source</C> and <C>props</C>; it stores a recipe, never data.</li>
        <li><strong>Card</strong>: a short version of a view that you pin to the dashboard.</li>
      </UL>
      <H2>Pages</H2>
      <UL>
        {docsNav.slice(1).map((item) => (
          <li key={item.href}>
            <Link href={item.href} className="underline">{item.title}</Link>
          </li>
        ))}
      </UL>
    </>
  )
}
