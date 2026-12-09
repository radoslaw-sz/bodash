import type { Metadata } from "next"

import Link from "next/link"

import { C, Code, H2, P, PageTitle, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Writing connectors" }

export default function WritingConnectors() {
  return (
    <>
      <PageTitle eyebrow="Docs">Writing connectors</PageTitle>
      <P>
        A connector maps a provider onto core entities. The fastest start is to ask the agent:{" "}
        <C>/mcp__bodash__build-connector &lt;id&gt;</C> scaffolds the package from a scan proposal. With your namespace{" "}
        (<C>acme.jira</C>) it writes the connector in your own project instead.
      </P>
      <Code>{`defineConnector({ manifest, bind, fetch })`}</Code>
      <H2>Parts</H2>
      <UL>
        <li><strong>manifest</strong>: credential fields, <C>detect</C> hints for the scan prompt, resources (each maps to an entity kind), extra capabilities and unbound view templates.</li>
        <li><strong>entities</strong> (your own connectors): when no built-in kind fits, declare one, <C>{`{ kind: "acme.email", fields, timeField }`}</C>, as plain data. Flat fields; numbers name their unit; dates are ISO 8601 with a zone.</li>
        <li><strong>bind.repo</strong>: turns repositories into queries; <C>perValue((v) =&gt; params from v.ids)</C> gives one per repository. Never put repository ids in credentials.</li>
        <li><strong>fetch</strong>: returns <C>{"{ data, truncated }"}</C> or a bare array. Honour <C>ctx.range</C> and page through it.</li>
        <li><strong>enrich</strong>: per-item fields (N+1 calls) are declared as <C>resource.enriched</C> and filled for the rows a widget shows.</li>
      </UL>
      <H2>Rules</H2>
      <UL>
        <li>Reach the network only through <C>ctx.http</C> (cache, ETag, rate limit, SSRF guard), never the global <C>fetch</C>.</li>
        <li>Fill <C>refs</C> with cross-system ids (commit SHAs, ticket keys).</li>
        <li>Built in: register in <C>apps/portal/lib/plugins.ts</C> and add the package to <C>transpilePackages</C>. In your own project: nothing to register.</li>
        <li>Every connector carries <C>describeConnectorSources(import.meta.dirname)</C>; it fails on global <C>fetch</C>.</li>
        <li>
          And <C>describeConnectorData(connector, import.meta.dirname)</C>: each resource&apos;s live fetch runs against recorded API responses
          (<C>recordings/&lt;resource&gt;.json</C>, anonymised) and every record must match its entity kind. <C>bodash deploy</C> runs the same check.
        </li>
        <li>
          Your own connectors use a namespace (<C>acme.jira</C>) and live in{" "}
          <Link href="/docs/own-project" className="underline underline-offset-4">your own project</Link>; <C>renamedFrom</C> keeps old ids
          working.
        </li>
      </UL>
    </>
  )
}
