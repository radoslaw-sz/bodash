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
]

/** Advisory lock keys (first int: BoDash; second: what is locked). */
export const LOCK = { app: 0x0b0da5, migrate: 1, dashboard: 2, progress: 3, sandbox: 4, importConfig: 5 } as const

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
