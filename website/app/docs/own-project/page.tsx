import type { Metadata } from "next"

import { C, Code, H2, P, PageTitle, Table, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Your own connectors" }

export default function OwnProject() {
  return (
    <>
      <PageTitle eyebrow="Docs">Your own connectors</PageTitle>
      <P>
        When BoDash lacks a connector for a service you use, and it would not belong in BoDash itself (an internal API, your own
        status page), it goes into your BoDash project, the folder <C>npx @bodash-app/cli new</C> made. When a scan finds such a
        service, BoDash offers the command with your namespace; paste it into Claude Code, from any repository (the MCP server
        tells the agent where the project is):
      </P>
      <Code>{`/mcp__bodash__build-connector calm-otter.jira   # the agent writes connectors/jira.ts in your project
npx bodash deploy                               # in the project: tests, bundle, restart your instance (the agent runs it)
npx bodash dev                                  # optional: a scratch instance on 127.0.0.1:3100, own empty data, reloads your connectors`}</Code>
      <UL>
        <li>
          <C>connectors/&lt;name&gt;.ts</C> holds one connector each (<C>&lt;namespace&gt;.&lt;name&gt;</C>), written against{" "}
          <C>@bodash-app/sdk</C> from npm. <C>bodash deploy</C> bundles them into one file, and the official image loads it at
          start-up. There is no image to build, and no BoDash code in your repository.
        </li>
        <li>
          <C>sandbox-blocks/&lt;id&gt;/</C> keeps your sandbox blocks in git: <C>bodash blocks pull</C> saves them from the instance,{" "}
          <C>bodash deploy</C> saves a changed one as a new version. Views stay in the instance.
        </li>
        <li>
          <C>bodash upgrade</C> first checks that the new image runs your connectors (the SDK it provides), then backs up and switches.
        </li>
        <li>
          A connector reaches the network only through <C>ctx.http</C>. <C>bodash deploy</C> refuses a bundle in which a connector or
          one of its dependencies uses the network directly.
        </li>
        <li>Catalog blocks (server components) still need a build: write them in a bodash checkout (docs/DEPLOY.md in the repository).</li>
      </UL>
      <P>
        The reference project is <C>examples/project-acme</C> in the repository.
      </P>
      <H2>Layout</H2>
      <Table
        head={["Path", "What it is"]}
        rows={[
          [<C key="m">bodash.ext.json</C>, "Your namespace and the SDK range, e.g. { \"namespace\": \"calm-otter\", \"sdk\": \"^1\" }."],
          [<C key="c">connectors/&lt;name&gt;.ts</C>, "One connector: export default defineConnector(...). Its other modules and tests go in connectors/<name>/."],
          [<C key="s">sandbox-blocks/&lt;id&gt;/</C>, "block.tsx and block.json of a sandbox block."],
          [<C key="d">docker-compose.yml</C>, "The instance (official image, ./.bodash/ext mounted read-only) and the dev instance."],
          [<C key="e">.env</C>, "Secrets, the API token, BODASH_NAMESPACE and, optionally, BODASH_DEV_CONNECTIONS for the dev instance; never in git."],
          [<C key="a">AGENTS.md</C>, "The rules for your AI agent: only @bodash-app/sdk, only ctx.http, ids with your namespace."],
        ]}
      />
      <H2>Versions</H2>
      <P>
        The project pins <C>@bodash-app/cli</C> (the BoDash version its instance runs) and <C>@bodash-app/sdk</C> (what your
        connectors are written against). The bundle carries the SDK it was built with; an instance whose SDK is older, or of
        another major, switches the extension off and says why (Setup, <C>/api/health</C>). To move on: install a newer CLI, then{" "}
        <C>npx bodash upgrade</C>.
      </P>
      <H2>Another host</H2>
      <P>
        <C>bodash deploy --image &lt;tag&gt;</C> builds the official image plus your bundle (two lines, no Next.js build). Push it and
        run it where your instance lives.
      </P>
      <H2>What a project does not check</H2>
      <UL>
        <li>
          Catalog blocks in a checkout go through ESLint with an import allowlist. A project has no catalog blocks; its connectors
          get the source and bundle scan only (network and imports).
        </li>
        <li>
          The bundle is trusted code in the instance&apos;s process, like a connector built into the image: whoever can write to{" "}
          <C>.bodash/ext</C> on the host runs code next to the encryption key.
        </li>
        <li>
          The dev instance runs without sign-in and only on <C>127.0.0.1</C>. Never publish its port.
        </li>
        <li>
          Sandbox block versions are numbered by each instance (dev and production differ), and the views that pin a version are not in
          git.
        </li>
      </UL>
    </>
  )
}
