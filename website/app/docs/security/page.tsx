import type { Metadata } from "next"

import { C, H2, P, PageTitle, Table, UL } from "@/components/docs/prose"

export const metadata: Metadata = { title: "Security" }

export default function Security() {
  return (
    <>
      <PageTitle eyebrow="Docs">Security</PageTitle>
      <UL>
        <li><strong>Self-hosted.</strong> Nothing leaves your infrastructure, except an optional anonymous usage ping that is off by default.</li>
        <li><strong>Read-only.</strong> Connectors only read.</li>
        <li><strong>Secrets stay on the server.</strong> Credentials come from Portal forms or <C>BODASH_CONNECTIONS</C>, never through MCP. In Postgres they are AES-256-GCM encrypted, bound to the record.</li>
        <li><strong>Auth always on in production.</strong> Accounts with roles (viewer, editor, admin, owner) and invitation links, plus the instance password as a way back in; hashed API tokens (<C>bdsh_…</C>) with scopes that never exceed their owner&apos;s role, revocable.</li>
        <li><strong>Sign in with GitHub.</strong> A GitHub App with read access to members and email addresses; nobody&apos;s GitHub token is stored. Access ends when someone leaves the organisation.</li>
      </UL>
      <H2>Tokens and sign-in</H2>
      <P>
        Scopes: <C>read</C>, <C>views:write</C>, <C>data:read</C>, <C>scan:write</C>,{" "}
        <C>admin</C>. Only a hash is stored; each token shows when it was last used. Use one per
        machine, with narrow scopes. <C>bodash login</C> keeps it in the CLI&apos;s own config file
        (<C>~/.config/bodash/config.json</C>, readable by that user only), not in Claude Code&apos;s
        settings; the authorize page sends it to the CLI on 127.0.0.1 only, never framed, and only for a
        request from BoDash&apos;s own origin. Failed logins are limited (5 per 15 minutes per client).
      </P>
      <H2>If the instance password leaked</H2>
      <P>
        Change <C>BODASH_ADMIN_PASSWORD</C> and <C>BODASH_AUTH_SECRET</C> and restart: every session ends. Waiting
        invitations, reset links and API tokens do not, so disable unknown accounts, revoke unknown links and tokens
        (those of the instance password too), and check the audit log. <C>docs/DEPLOY.md</C> has the steps and the queries.
      </P>
      <H2>What encryption protects</H2>
      <P>
        A leaked dump or backup, and anyone with read-only database access. It does not protect
        against someone who has both the instance&apos;s environment and the database. Back up the
        dump and <C>.env</C> separately.
      </P>
      <H2>Outbound requests</H2>
      <P>
        Connectors reach the network only through one SSRF-guarded client. The address is checked
        when the socket connects and on every redirect, so DNS rebinding does not work.
      </P>
      <UL>
        <li>Never reachable: link-local and cloud metadata addresses, multicast, <C>0.0.0.0/8</C>.</li>
        <li>Private ranges are refused until listed in <C>BODASH_HTTP_ALLOW_PRIVATE</C>.</li>
        <li>Proxy environment variables are ignored for connector requests.</li>
      </UL>
      <H2>Sandboxed AI code</H2>
      <Table
        head={["Attempt", "Result"]}
        rows={[
          ["Network (fetch, XHR, WebSocket, images, workers, nested frames)", "No request leaves; CSP default-src 'none'"],
          ["eval, new Function", "Blocked"],
          ["Parent cookies, storage, document", "SecurityError (opaque origin)"],
          ["Navigation, window.open, form submit", "No request; the frame is removed"],
          ["Infinite loops, heavy regex", "Stopped by the guard or watchdog; the page stays responsive"],
        ]}
      />
      <P>
        These are automated tests in Chromium (<C>packages/sandbox/e2e</C>). Keep the Portal&apos;s{" "}
        <C>frame-src</C> header and use a separate sandbox origin in production.
      </P>
    </>
  )
}
