import type { Metadata } from "next"

import { C, Code, H2, P, PageTitle, Table } from "@/components/docs/prose"

export const metadata: Metadata = { title: "CLI reference" }

export default function Cli() {
  return (
    <>
      <PageTitle eyebrow="Docs">CLI reference</PageTitle>
      <P>
        The npm package <C>@bodash-app/cli</C> (command <C>bodash</C>) installs and runs an instance, and is the MCP server for
        Claude Code. Use <C>npx @bodash-app/cli@&lt;version&gt; …</C> to pick a version.
      </P>
      <Table
        head={["Command", "What it does"]}
        rows={[
          [<C key="i">init [--dir D] [--port N] [--url URL] [--telemetry|--no-telemetry] [--no-mcp] [--no-scan] [--yes] [--dry-run]</C>, "Install an instance in ~/.bodash (BODASH_HOME or --dir to change it): compose file, .env with generated secrets, start on the first free port from 3000, sign this computer in, open a sign-in link. Then, asked first (--yes: without asking): connect Claude Code (claude mcp add -s user, no secret in it) and scan the repository it was run in."],
          [<C key="l">login [url] [--token-stdin] [--no-default]</C>, "Sign this computer's CLI in to a BoDash: opens its /cli/authorize page, one click. The token goes to ~/.config/bodash/config.json (mode 600); bodash mcp, scan, prompt and discovery read it there. --token-stdin: paste a token from API tokens (no browser)."],
          [<C key="lo">logout [url]</C>, "Forget the saved login (revoke the token under API tokens)."],
          [<C key="o">open</C>, "Open the instance in the browser, signed in: a one-time link valid for 10 minutes."],
          [<C key="n">new &lt;namespace&gt; [--dir D] [--port N] [--yes] [--dry-run]</C>, "Your own project: a repository for your connectors and sandbox blocks, plus the instance that runs them."],
          [<C key="d">dev [--port N]</C>, "In a project: a second instance on 127.0.0.1:3100 (no sign-in, own data) that reloads your connectors as you edit."],
          [<C key="dp">deploy [--skip-tests] [--image TAG]</C>, "In a project: tests, bundle the connectors, restart the instance, report the extension; sync sandbox-blocks/. --image builds the official image plus the bundle instead."],
          [<C key="bp">blocks pull</C>, "In a project: save the instance's sandbox blocks into sandbox-blocks/."],
          [<C key="u">upgrade [--to VERSION] [--force]</C>, "Back up, set BODASH_VERSION (default: the CLI's version), pull, restart, wait for health. In a project it first checks that the image runs your connectors."],
          [<C key="b">backup</C>, "pg_dump and a copy of .env as two files in backups/. Store them apart."],
          [<C key="r">restore &lt;file.sql&gt; --yes</C>, "Replace the data with a dump (use the .env saved with it)."],
          [<C key="m">mcp</C>, "The MCP server for Claude Code (stdio, a thin client over the Portal API)."],
          [<C key="s">scan &lt;dir&gt;</C>, "Headless discovery via claude -p, read-only; submits the result."],
          [<C key="si">store import</C>, ".bodash/ (a checkout) → Postgres."],
          [<C key="t">token …, secrets rotate, migrate</C>, "Run on the database directly; in the container: docker compose exec app bodash …"],
        ]}
      />
      <H2>Configuration</H2>
      <Table
        head={["Variable", "Meaning"]}
        rows={[
          [<C key="1">BODASH_DATABASE_URL</C>, "Postgres. Without it a checkout uses files in .bodash/."],
          [<C key="2">BODASH_ADMIN_PASSWORD, BODASH_AUTH_SECRET</C>, "UI password and a 32+ character session secret. A production build refuses to start without them."],
          [<C key="3">BODASH_ENCRYPTION_KEY</C>, "32 bytes, base64 or hex. Encrypts credentials in the database."],
          [<C key="4">BODASH_CONNECTIONS</C>, "Credentials as JSON from the environment (read-only in the UI)."],
          [<C key="5">BODASH_URL</C>, "The URL people and tools reach the instance on."],
          [<C key="6">BODASH_SANDBOX_ORIGIN</C>, "A separate origin for sandbox frames (recommended)."],
          [<C key="7">BODASH_HTTP_ALLOW_PRIVATE</C>, "CIDRs a connector may reach inside your network."],
          [<C key="8">BODASH_TELEMETRY</C>, "1 enables the anonymous daily usage ping; off by default."],
        ]}
      />
      <H2>Rotating the encryption key</H2>
      <Code>{`# 1. new key
openssl rand -base64 32
# 2. .env: BODASH_ENCRYPTION_KEY=<new>  BODASH_ENCRYPTION_KEYS_OLD=<old>
# 3. restart every replica, then
docker compose exec app bodash secrets rotate
# 4. check recordsPerKey in /api/health, drop BODASH_ENCRYPTION_KEYS_OLD, restart`}</Code>
      <P>
        Full deployment guide (replicas, reverse proxy, rollback): docs/DEPLOY.md in the
        repository.
      </P>
    </>
  )
}
