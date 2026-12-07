import type { Metadata } from "next"

import Link from "next/link"

import { C, Code, H2, P, PageTitle, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Writing blocks" }

export default function WritingBlocks() {
  return (
    <>
      <PageTitle eyebrow="Docs">Writing blocks</PageTitle>
      <P>
        Catalog blocks are one file: <C>packages/ui-blocks/src/blocks/&lt;id&gt;.block.tsx</C>{" "}
        with <C>export default defineBlock(...)</C>. Then regenerate the registry:
      </P>
      <Code>{`pnpm --filter @bodash/ui-blocks gen`}</Code>
      <H2>Manifest</H2>
      <UL>
        <li><C>shapes</C>: which shapes it renders (default <C>[&quot;list&quot;]</C>).</li>
        <li><C>fieldRefs(props)</C>: the fields its props name, so the Portal can check them.</li>
        <li><C>inputs</C>: named extra sources (<C>main</C> is <C>source</C>).</li>
        <li><C>query: true</C>: lets the block re-read an own input from the browser.</li>
        <li><C>examples</C>: props plus a few fixture rows. They drive the snapshot test, the catalog preview and the agent&apos;s example. The description is written for the AI.</li>
      </UL>
      <H2>Rules</H2>
      <UL>
        <li>Block code runs on the server. <C>pnpm lint</C> enforces an import allowlist and bans network, process and dynamic code.</li>
        <li>Interactive parts go in a <C>*-view.tsx</C> file marked <C>&quot;use client&quot;</C>; constants stay in the <C>.block.tsx</C>.</li>
        <li>Update snapshots with <C>vitest run -u</C>.</li>
      </UL>
      <H2>Outside this repo</H2>
      <P>
        Catalog blocks are server components, so your own (<C>acme.timeline</C>) are built into an image: write them against{" "}
        <C>@bodash-app/sdk</C> in <C>extensions/&lt;namespace&gt;</C> of a bodash checkout and build with{" "}
        <C>BODASH_EXTENSIONS_DIR</C>. An extension that does not fit is switched off with a reason; the instance keeps running. In{" "}
        <Link href="/docs/own-project" className="underline underline-offset-4">your own project</Link>, keep sandbox blocks in git instead: no build.
      </P>
    </>
  )
}
