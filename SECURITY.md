# Security policy

BoDash holds credentials for your providers (GitHub, Vercel, …) and runs AI-written code in a sandbox, so we take
reports seriously.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately through GitHub:
[Security › Report a vulnerability](https://github.com/radoslaw-sz/bodash/security/advisories/new).

Include what you can: the affected version (`/api/version` or the image tag), how to reproduce it, and what an
attacker gains. A proof of concept helps; please do not test against instances you do not own.

What to expect:

- an acknowledgement within **3 working days**;
- an assessment and a plan (or a reasoned "not a vulnerability") within **14 days**;
- a fix in a release, then a published GitHub Security Advisory crediting you, unless you prefer otherwise.

We ask that you keep the details private until a fixed release is out, or 90 days have passed, whichever comes first.

## Supported versions

BoDash is pre-1.0: only the **latest release** gets security fixes. Upgrade with `npx @bodash-app/cli@latest upgrade`.

## Scope

In scope, among others:

- getting around authentication or token scopes (`proxy.ts`, `bdsh_` tokens, the admin session, the login limiter);
- reading credentials: from the database without the encryption key, through the API, MCP, logs or a sandbox block;
- escaping the sandbox frame (network access, the parent page, cookies, tokens, other widgets' data);
- SSRF through a connector past the outbound guard (`safe-fetch.ts`): metadata, link-local or unlisted private addresses;
- prompt content served by the Portal that makes an agent leak secrets or act beyond the request.

Out of scope: instances run with `BODASH_AUTH=disabled` or with the port exposed without TLS, attacks that need the
instance's environment (`.env`) or admin access, missing hardening headers without a demonstrated impact, and
vulnerabilities in dependencies without a path to exploit them in BoDash (report those upstream).

The security model is described in [docs/DEPLOY.md](docs/DEPLOY.md#security-model).
