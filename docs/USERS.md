# Users and roles

Design and rules of accounts in BoDash. Operating them: [DEPLOY.md](DEPLOY.md#users-and-roles).

**Built:** accounts, roles, sign in with GitHub, invitation links, the instance password as "break-glass", people's API tokens, view authors,
an audit log (written; no screen). **Planned:** sign in with GitHub (1b), OIDC (1c), private views and personal
dashboards (stage 2), an audit screen.

## Model

```
users            id, email (unique, any case), email_verified_at, name, password_hash, session_version, disabled_at
workspaces       id, name                      -- self-hosted: one row, "default" (core DEFAULT_WORKSPACE_ID)
memberships      workspace_id, user_id, role, role_source (manual|sso), role_source_ref, joined_via, last_seen_at
user_identities  provider, subject, user_id, login, last_verified_at      -- subject = the provider's stable id, never a login
invites          workspace_id, hash, kind (invite|reset), role, email, user_id, created_by, expires_at, used_at
audit_events     workspace_id, actor_id, action, target, data, at
api_tokens       + user_id, workspace_id, idle_ttl_days, expires_at
views            + created_by, updated_by      -- beside the spec, never in it (an export or git does not carry identities)
```

The **role belongs to the membership**, not to the user. An instance has one workspace; the UI never mentions it, and
views, connections and the rest do not belong to one.

## Roles

Data, not a switch (`ROLE_SCOPES`, `ROLE_RANK` in `core/server/auth.ts`); each role holds everything below it.

| Role | Scopes | May also |
|---|---|---|
| viewer | `read`, `data:read` | own API tokens |
| editor | + `views:write`, `scan:write` | views, dashboard, sandbox blocks, scans, dismissed suggestions |
| admin | + `admin` | people, connections (credentials), every token |
| owner | = admin | give or take the `owner` role |

`canAssignRole(actor, target, role)`: a role up to your own can be given; the role of someone who has one can only be
changed from above (an owner may change an owner); only an owner (or break-glass) gives `owner`. The same function
guards invitations, role changes, auto-join and (later) SSO mapping, which never gives `owner`.

An API token acts as its owner: `effectiveScopes(role, token.scopes)`. A role change applies to its tokens at once;
disabling the account stops them. Tokens from before accounts have no owner: they are the instance password's.

## Sign-in and sessions

- A session cookie is `{ u, v, exp }`: the user id and their `session_version` (bumped by a new password, disabling,
  enabling and "sign out everywhere"), signed like before. The role is read from the database for every request (cached 15 s per process; a
  change on another replica arrives through `NOTIFY 'bodash', 'user:<id>'`).
- Nothing is passed from the proxy to the app: `currentActor()` works the actor out again from the cookie, so there is no
  header to forge or replay and a path the proxy skips gets the same answer.
- Passwords: scrypt (`scrypt$N$r$p$salt$hash`, parameters in the hash, rehash on login when they are raised).
- Invitations and resets are one-time links (hash stored, 7 days). The email an admin types into an invitation is trusted
  and fixed; one the person types is not confirmed. Accounts are linked to a provider identity automatically only by a
  confirmed email, otherwise by "Link" from a signed-in session.

### The instance password ("break-glass")

A principal of the auth layer, not a role: it signs in as `owner` with a fixed id (`BREAK_GLASS_ID`). Its sessions carry a
version derived from the password, so changing `BODASH_ADMIN_PASSWORD` ends them, those from `bodash open` links included
(after a leak: [DEPLOY.md](DEPLOY.md#if-the-instance-password-leaked)). `BODASH_BREAK_GLASS=form|cli-only|off`.
With `off` the instance refuses to start without an active owner (and without Postgres), and tokens without an owner are
refused.

## Your own account

`/account`: name (at most 80 characters), password (the current one is asked, attempts are limited) and "sign out
everywhere else". Both of the last two raise `session_version`; this browser gets a new cookie. Tokens are not touched.

## Sign in with GitHub

A **GitHub App** (not an OAuth App), created from Settings › Sign-in with the manifest flow: *Members: read* and *Email
addresses: read*, no webhook, private to the organisation. Its installation reads who belongs to the organisation, so a
person's token is used once, to learn who they are, and never stored. The app's secrets are encrypted like connection
credentials (`sign_in_providers`); it can come from `BODASH_GITHUB_*` instead. One per workspace.

**Who a sign-in is** (`lib/github-signin.ts`), after checking membership of an allowed organisation:
1. the account the identity is linked to (`user_identities`, by GitHub's numeric id, never the login);
2. an invitation link being accepted;
3. an account with the same address, when GitHub verified it, an admin vouched for it, and the account is at most an
   **editor** (admins and owners link it themselves under Account);
4. an open invitation made for that address;
5. with "members may join", a new account (viewer or editor by default, or the role of their teams).

An identity of one host (`github`, `github:<host>`) never reaches an account linked on another.

**Roles from teams:** the highest mapped team wins, never owner. Such a role is marked as managed (`role_source = sso`);
an admin setting a role by hand pins it, until "Let GitHub manage the role".

**Leaving the organisation:** checked at every sign-in and every six hours (`lib/github-sync.ts`, one replica claims
each run). An account that joined through GitHub or has no password is **disabled**; an invited one with a password only
loses the link. Before anything is taken away the person is asked about by name. **A GitHub that does not answer takes
nothing away**; after 30 days without a confirmation, GitHub-only accounts stop signing in with it and their tokens are
refused.

**A password for a GitHub account:** there is no mail server, so "Set a password" goes through GitHub once more first.

## Rules that live in the store (`store-postgres/src/users.ts`)

- Seats: editors and above count (`Entitlements.maxEditors`, unlimited); disabled accounts and break-glass do not,
  waiting invitations do not (the limit is checked when one is used). A newcomer with no seat left joins as a viewer, never
  fails to sign in.
- With break-glass `off` the last active owner cannot be demoted or disabled.
- Role changes, new members and disabling run in one transaction under one advisory lock.
- `last_seen_at` is written at most hourly, a token's `last_used_at` at most every minute.
- A token unused for 90 days stops working (`idle_ttl_days`; "never expires" is a deliberate choice).

## Limits

`getEntitlements(workspaceId)` in `core/server/extension-points.ts` is the one place limits are decided (seats, ways to
sign in, how long the audit log is kept); `registerEntitlements` lets an extension override them.

## Audit

`audit_events` records role and account changes, invitations, connection saves and deletes (which keys, never values),
view create / update / delete, sandbox block saves and deletes, scan submits and deletes, and a person's own account
changes, with the actor (a user id, or the break-glass id). Kept 90 days (`auditRetentionDays`).

## Not built yet

- **OIDC** (1c): discovery, PKCE, allowed domains, group → role, a per-provider "trust IdP emails" (Entra sends no
  `email_verified`).
- **Stage 2:** private vs team views, a personal dashboard next to the shared one, sharing a view with a person.
- An audit screen.
