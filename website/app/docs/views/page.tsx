import type { Metadata } from "next"

import { C, Code, H2, Note, P, PageTitle, Table, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Views & specs" }

export default function Views() {
  return (
    <>
      <PageTitle eyebrow="Docs">Views & specs</PageTitle>
      <P>
        A view is declarative JSON. Each widget names a block, a data source (with a date range
        and a server-side transform) and props. The Portal runs the recipe every time the widget
        opens, so it is always current.
      </P>
      <Code>{`{
  "id": "commits-per-day",
  "title": "Commits per day",
  "widgets": [{
    "id": "chart",
    "block": "chart",
    "source": {
      "connector": "github",
      "resource": "commits",
      "range": { "last": "30d" },
      "transform": {
        "groupBy": { "field": "timestamp", "bucket": "day" },
        "aggregate": [{ "op": "count", "as": "commits" }]
      }
    },
    "props": { "type": "bar", "series": [{ "field": "commits", "label": "Commits" }] }
  }]
}`}</Code>
      <H2>Source and range</H2>
      <P>
        <C>source</C> is <C>{"{ connector, resource, params, scope, range?, transform? }"}</C>.{" "}
        <C>range</C> is <C>{'{ "last": "30d" }'}</C> or <C>since</C>/<C>until</C> (relative values
        such as <C>-3d</C> work). Connectors page through everything inside the range, up to a
        cap; past it the result is marked truncated.
      </P>
      <H2>Transform</H2>
      <Table
        head={["Operation", "Meaning"]}
        rows={[
          [<C key="w">where</C>, "Filter rows by field, operator and value."],
          [<C key="g">groupBy</C>, <>Group by a field; time fields take a <C>hour/day/week/month</C> bucket.</>],
          [<C key="a">aggregate</C>, <><C>count</C>, <C>sum</C>, <C>avg</C>, <C>min</C>, <C>max</C>, each with an <C>as</C> name.</>],
          [<C key="s">sort</C>, "Sort by a field; a leading minus sorts descending."],
          [<C key="l">limit</C>, "Keep the first N rows."],
        ]}
      />
      <H2>Derived shape</H2>
      <P>The output shape is derived from the transform, never stored:</P>
      <UL>
        <li>no <C>groupBy</C> → <C>list</C></li>
        <li><C>groupBy</C> + <C>aggregate</C> → <C>series</C> (<C>{"{ bucket, <as> }"}</C>)</li>
        <li><C>groupBy</C> alone → <C>grouped</C></li>
      </UL>
      <H2>Blocks</H2>
      <P>
        <C>table</C>, <C>list</C>, <C>grouped-list</C>, <C>timeline</C>, <C>stat</C>,{" "}
        <C>stat-row</C>, <C>chart</C> (bar, line, area, pie, radial), <C>note</C>,{" "}
        <C>commit-heatmap</C>, <C>ref-graph</C> and <C>sandbox</C>. Each declares the shapes it
        renders and the fields its props refer to.
      </P>
      <H2>Validation</H2>
      <P>
        The Portal checks every field, type and output shape on save. A stored widget that no
        longer fits shows “Widget needs updating” with the errors instead of an empty screen.
        Exact schemas for your instance: <C>GET /api/catalog</C> or the <C>list_catalog</C> tool.
      </P>
      <H2>Scope and cards</H2>
      <P>
        A widget reads from a scope: a map of dimensions (<C>repo</C>, <C>connection</C>), each{" "}
        <C>&quot;*&quot;</C> or a list of ids. <C>source.scope</C> overrides <C>view.scope</C>{" "}
        per dimension. A view also defines <C>cards[]</C>, its short versions; the first is the
        main card. Pinned cards form the dashboard.
      </P>
      <Note>
        More worked examples (PRs open longer than 3 days, failed workflow runs, deployments per
        environment) are in the repository: docs/views-acceptance.md.
      </Note>
    </>
  )
}
