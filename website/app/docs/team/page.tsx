import type { Metadata } from "next"
import Link from "next/link"

import { C, Code, H2, Note, P, PageTitle, Table, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Users & sign-in" }

export default function Team() {
  return (
    <>
      <PageTitle eyebrow="Docs">Users and sign-in</PageTitle>
      <P>
        Your team opens the same BoDash, each with their own account. Accounts need Postgres, which a BoDash project made
        with <C>new</C> already runs.
      </P>
      <H2>Roles</H2>
      <Table
        head={["Role", "May"]}
        rows={[
          ["viewer", "See the dashboard, views and their data. Create their own API tokens."],
          ["editor", "Also change views, the dashboard, sandbox blocks and scans."],
          ["admin", "Also manage people, connections (credentials) and every token."],
          ["owner", "Also give and take away the owner role."],
        ]}
      />
      <H2>Invite someone</H2>
      <P>
        Open the menu at the bottom of the sidebar, then <strong>Users</strong>. Pick a role and, if you like, an email
        address. BoDash gives you a link that works once, for 7 days: send it yourself, no mail server is needed. A
        password reset is the same kind of link.
      </P>
      <H2>Sign in with GitHub</H2>
      <P>
        Under <strong>Single sign-on</strong>, type your organisation and let BoDash create the GitHub App, then install
        it. You need to own the organisation. Choose who gets in:
      </P>
      <UL>
        <li><strong>Invited people</strong>: only those you invited.</li>
        <li><strong>Whole organisation</strong>: every member, with a default role or the role of their teams.</li>
      </UL>
      <P>
        Someone who leaves the organisation loses access at their next sign-in, or within six hours. If GitHub cannot be
        asked, nothing changes. People outside the organisation see a 404 page from GitHub: add them to it first.
      </P>
      <Note>GitHub Enterprise Server is supported but has not been tried against a live server.</Note>
      <H2>Claude Code for each person</H2>
      <P>Everyone signs their own computer in. The token acts as them and never does more than their role.</P>
      <Code>{`npx @bodash-app/cli login https://bodash.example.com`}</Code>
      <H2>If you are locked out</H2>
      <P>
        The instance password keeps working and signs in as owner. On the machine that runs BoDash you can also make an
        owner invitation, or turn GitHub sign-in off:
      </P>
      <Code>{`docker compose exec app bodash user invite --role owner
docker compose exec app bodash sign-in disable github`}</Code>
      <H2>Not there yet</H2>
      <P>
        Views and the dashboard are shared: everyone who signs in sees all of them. Private views, sharing with one person
        and other sign-in providers (OIDC) are not built. See also <Link href="/docs/security" className="underline">Security</Link>.
      </P>
    </>
  )
}
