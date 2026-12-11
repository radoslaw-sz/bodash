import type { Metadata } from "next"

import Link from "next/link"

import { C, Code, H2, P, PageTitle, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Quickstart" }

export default function Quickstart() {
  return (
    <>
      <PageTitle eyebrow="Docs">Quickstart</PageTitle>
      <P>You need Docker and Node 20.9+. There are two ways to use BoDash:</P>
      <UL>
        <li>
          <strong>Run it</strong>: <C>npx @bodash-app/cli new</C>. A folder of yours that runs BoDash from the official image
          and holds your own connectors and sandbox blocks, when you want some. See{" "}
          <Link href="/docs/own-project" className="underline underline-offset-4">Your own connectors</Link>.
        </li>
        <li>
          <strong>Contribute</strong>: clone the repository. Built-in connectors and catalog blocks, through a pull request.
        </li>
      </UL>
      <P>To run it:</P>
      <H2>1. Install</H2>
      <Code>{`mkdir bodash && cd bodash
npx @bodash-app/cli new`}</Code>
      <P>
        Make a folder for BoDash first: it becomes your BoDash project, a folder you can keep in git. <code>new</code> asks
        where to put it (this folder, or <code>~/bodash</code> when this one is not empty or sits inside a git
        repository) and a namespace for your own connectors (Enter takes a random one, e.g. <code>calm-otter</code>;
        it goes into their ids, so pick a readable one if you like). It writes <code>docker-compose.yml</code> and a{" "}
        <code>.env</code> with generated secrets (kept out of git), starts BoDash and Postgres on the first free port
        from 3000, signs this computer&apos;s CLI in and opens BoDash in your browser, already signed in. Then it asks:
        connect Claude Code (it runs <code>claude mcp add -s user …</code>, a command with no secret in it), and, when
        you ran it inside a repository, scan that repository now (you watch it live in the browser).{" "}
        <code>--yes</code> takes the defaults; <code>--no-mcp</code> / <code>--no-scan</code> skip the questions. Later,{" "}
        <code>npx @bodash-app/cli open</code> opens BoDash again, from anywhere.
      </P>
      <H2>2. Connect Claude Code</H2>
      <P>
        <code>new</code> does it on the machine it runs on. On another computer, or for a BoDash on a server:
      </P>
      <Code>{`npx @bodash-app/cli login https://bodash.example.com`}</Code>
      <P>
        It opens BoDash; one click on Authorize. The CLI keeps the token in{" "}
        <code>~/.config/bodash/config.json</code> (mode 600), never in Claude Code&apos;s settings, and prints
        the <code>claude mcp add -s user …</code> command to run. Or use the plugin, with nothing to set:
      </P>
      <Code>{`/plugin marketplace add radoslaw-sz/bodash
/plugin install bodash@bodash`}</Code>
      <P>
        No browser on that computer: create a token under API tokens and paste it into{" "}
        <code>login --token-stdin</code>. Cursor and other MCP clients use the same server, with{" "}
        <code>BODASH_URL</code> and <code>BODASH_TOKEN</code> in their settings.
      </P>
      <H2>3. Scan and ask</H2>
      <P>In Claude Code, in each repository you want on the dashboard:</P>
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
      <H2>Invite your team</H2>
      <P>
        In BoDash, open the menu at the bottom of the sidebar, then <strong>Users</strong>, and send the invitation link.
        Or let them sign in with GitHub. See <Link href="/docs/team" className="underline">Users and sign-in</Link>.
      </P>
      <H2>Several instances</H2>
      <P>
        <code>bodash login</code> to each instance (local and production; <code>--no-default</code> keeps the
        current default) and register one MCP entry per instance with its own <code>BODASH_URL</code>; the token
        for each comes from the CLI&apos;s config. Upgrades, backups and configuration: see the CLI reference
        and Security pages.
      </P>
    </>
  )
}
