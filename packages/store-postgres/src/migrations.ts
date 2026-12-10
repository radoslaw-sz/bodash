import type { Db } from "./db"

/**
 * Schema migrations, applied in order on first use. Several instances may
 * start at once: the advisory lock makes one of them migrate while the others
 * wait, then find nothing left to do. Never edit a migration that shipped —
 * add the next one. Migrations only add (expand/contract): a column or table
 * goes away in a later release, so the previous version still reads the data.
 */
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "portal store",
    sql: `
      create table views (
        id          text primary key,
        spec        jsonb not null,
        created_at  timestamptz not null default now(),
        updated_at  timestamptz not null default now()
      );
      create table dashboard (
        id          smallint primary key check (id = 1),
        items       jsonb not null,
        updated_at  timestamptz not null default now()
      );
      create table scans (
        repo_id     text primary key,
        scan        jsonb not null,
        scanned_at  text
      );
      create table progress (
        repo_id     text primary key,
        doc         jsonb not null,
        updated_at  text not null
      );
      create table dismissed (
        kind        text not null,
        id          text not null,
        primary key (kind, id)
      );
      create table repo_connections (
        repo_id       text not null,
        connector     text not null,
        connection_id text not null,
        primary key (repo_id, connector)
      );
      create index repo_connections_connection on repo_connections (connection_id);
      create table settings (
        key         text primary key,
        value       jsonb not null
      );
      create table sandbox_block_versions (
        id          text not null,
        version     integer not null,
        doc         jsonb not null,
        js          text not null,
        css         text not null,
        sha256      text not null,
        created_at  timestamptz not null default now(),
        deleted_at  timestamptz,
        primary key (id, version)
      );
    `,
  },
  {
    version: 2,
    name: "connections, api tokens, login attempts",
    // Expand-only (a previous version keeps reading the data). `uid` is the AAD of the credentials: it never changes, so renaming a connection's `id` keeps them readable.
    sql: `
      create table connections (
        id          text primary key,
        uid         uuid not null unique default gen_random_uuid(),
        connector   text not null,
        name        text,
        config      jsonb not null default '{}',
        secret_ct   bytea,
        secret_iv   bytea,
        key_id      text,
        secret_ref  text,
        updated_at  timestamptz not null default now()
      );
      create table api_tokens (
        id            uuid primary key default gen_random_uuid(),
        name          text not null,
        hash          text not null unique,
        scopes        text[] not null,
        created_at    timestamptz not null default now(),
        last_used_at  timestamptz,
        revoked_at    timestamptz
      );
      create table login_attempts (
        key            text primary key,
        failures       integer not null,
        window_start   timestamptz not null,
        blocked_until  timestamptz
      );
    `,
  },
  {
    version: 3,
    name: "users, memberships, invites, audit",
    // Expand-only. The role lives on the membership; an
    // instance has the one `default` workspace (ids: core `DEFAULT_WORKSPACE_ID`, `BREAK_GLASS_ID`). Views, connections and the rest
    // do not belong to a workspace. `created_by` / `updated_by` / `actor_id` hold a user id or the break-glass id.
    sql: `
      create table users (
        id                uuid primary key default gen_random_uuid(),
        email             text not null,
        email_verified_at timestamptz,
        name              text not null,
        password_hash     text,
        session_version   integer not null default 1,
        created_at        timestamptz not null default now(),
        disabled_at       timestamptz
      );
      create unique index users_email on users (lower(email));
      create table workspaces (
        id          uuid primary key default gen_random_uuid(),
        name        text not null,
        created_at  timestamptz not null default now()
      );
      insert into workspaces (id, name) values ('00000000-0000-4000-8000-000000000002', 'default');
      create table memberships (
        workspace_id    uuid not null references workspaces (id),
        user_id         uuid not null references users (id) on delete cascade,
        role            text not null check (role in ('viewer', 'editor', 'admin', 'owner')),
        role_source     text not null default 'manual' check (role_source in ('manual', 'sso')),
        role_source_ref text,
        joined_via      text not null default 'invite' check (joined_via in ('invite', 'github', 'oidc', 'cli')),
        created_at      timestamptz not null default now(),
        last_seen_at    timestamptz,
        primary key (workspace_id, user_id)
      );
      create index memberships_user on memberships (user_id);
      create table user_identities (
        provider         text not null,
        subject          text not null,
        user_id          uuid not null references users (id) on delete cascade,
        login            text,
        last_verified_at timestamptz,
        created_at       timestamptz not null default now(),
        primary key (provider, subject)
      );
      create index user_identities_user on user_identities (user_id);
      create table invites (
        id           uuid primary key default gen_random_uuid(),
        workspace_id uuid not null references workspaces (id),
        hash         text not null unique,
        kind         text not null default 'invite' check (kind in ('invite', 'reset')),
        role         text check (role in ('viewer', 'editor', 'admin', 'owner')),
        email        text,
        user_id      uuid references users (id) on delete cascade,
        created_by   uuid not null,
        created_at   timestamptz not null default now(),
        expires_at   timestamptz not null,
        used_at      timestamptz
      );
      create table audit_events (
        id           bigint generated always as identity primary key,
        workspace_id uuid,
        actor_id     uuid,
        action       text not null,
        target       text,
        data         jsonb,
        at           timestamptz not null default now()
      );
      create index audit_events_at on audit_events (at);
      alter table api_tokens add column user_id uuid references users (id) on delete cascade;
      alter table api_tokens add column workspace_id uuid;
      alter table api_tokens add column idle_ttl_days integer;
      alter table api_tokens add column expires_at timestamptz;
      alter table views add column created_by uuid;
      alter table views add column updated_by uuid;
    `,
  },
  {
    version: 4,
    name: "sign-in providers",
    sql: `
      create table sign_in_providers (
        workspace_id uuid not null references workspaces (id),
        provider     text not null,
        config       jsonb not null,
        secret_ct    bytea,
        secret_iv    bytea,
        key_id       text,
        updated_by   uuid,
        updated_at   timestamptz not null default now(),
        primary key (workspace_id, provider)
      );
    `,
  },
]

/** Advisory lock keys (first int: BoDash; second: what is locked). */
export const LOCK = { app: 0x0b0da5, migrate: 1, dashboard: 2, progress: 3, sandbox: 4, importConfig: 5, users: 6, signIn: 7, githubSync: 8 } as const

export async function migrate(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock($1, $2)", [LOCK.app, LOCK.migrate])
    await tx.query("create table if not exists schema_migrations (version integer primary key, name text not null, applied_at timestamptz not null default now())")
    const done = new Set((await tx.query<{ version: number }>("select version from schema_migrations")).rows.map((r) => Number(r.version)))
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue
      // One statement per query (works with every driver); migrations hold no function bodies with ';'.
      for (const stmt of m.sql.split(";").map((x) => x.trim()).filter(Boolean)) await tx.query(stmt)
      await tx.query("insert into schema_migrations (version, name) values ($1, $2)", [m.version, m.name])
    }
  })
}
