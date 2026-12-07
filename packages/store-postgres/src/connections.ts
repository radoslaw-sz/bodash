import { randomUUID } from "node:crypto"
import type { Connection, ConnectionStore } from "@bodash/core"
import { needsRotation, open, seal, type Keyring } from "@bodash/core/server"
import type { Db, Queryable } from "./db"

/**
 * Connections (credentials) in Postgres, encrypted with AES-256-GCM
 * (`@bodash/core/server` secrets). Plain `config` stays readable, the
 * credentials are `secret_ct`/`secret_iv`/`key_id`, bound to the immutable
 * `uid`. `secret_ref = 'env:NAME'` points at an env variable holding the
 * credentials as a JSON object — for those who want no secret in the database
 * in any form. Every write sends `pg_notify('bodash', 'connection:<id>')` so
 * other instances drop their caches.
 */

export const NOTIFY_CHANNEL = "bodash"

interface Row {
  id: string
  uid: string
  connector: string
  name: string | null
  secret_ct: Buffer | null
  secret_iv: Buffer | null
  key_id: string | null
  secret_ref: string | null
}

const COLUMNS = "id, uid, connector, name, secret_ct, secret_iv, key_id, secret_ref"

export interface PostgresConnectionStore extends ConnectionStore {
  /** Re-encrypts records sealed with an old key; returns how many. */
  rotate(): Promise<number>
  /** Records per key id (health: 0 left on the old key means rotation is done). */
  keyReport(): Promise<Record<string, number>>
  /** Opens a stored canary (writes it on first use): a wrong or missing key shows up here instead of at the first connector. */
  checkKey(): Promise<{ ok: true } | { ok: false; error: string }>
}

export function createPostgresConnectionStore(db: Db, ring: Keyring, ready: () => Promise<unknown> = async () => {}): PostgresConnectionStore {
  const q = async <T>(sql: string, params?: unknown[], t: Queryable = db) => (await ready(), (await t.query<T>(sql, params)).rows)

  // A connection whose `secret_ref` cannot be read is listed without credentials (and logged once), so one missing
  // variable does not hide every connection; `get` — what a fetch reads through — throws, naming the variable, never a value.
  const warned = new Set<string>()
  const toConnection = (r: Row, strict: boolean): Connection => {
    let credentials: Record<string, string> = {}
    if (r.secret_ref) {
      const ref = readSecretRef(r.id, r.secret_ref)
      if ("error" in ref) {
        if (strict) throw new Error(ref.error)
        if (!warned.has(`${r.id}\0${ref.error}`)) {
          warned.add(`${r.id}\0${ref.error}`)
          console.warn(`[bodash] ${ref.error}`)
        }
      } else credentials = ref.credentials
    } else if (r.secret_ct && r.secret_iv && r.key_id) {
      credentials = open(ring, r.uid, { ct: r.secret_ct, iv: r.secret_iv, keyId: r.key_id })
    }
    return { id: r.id, connector: r.connector, ...(r.name ? { name: r.name } : {}), credentials }
  }

  const notify = (t: Queryable, id: string) => t.query("select pg_notify($1, $2)", [NOTIFY_CHANNEL, `connection:${id}`])

  return {
    list: async (connectorId) => {
      const rows = connectorId
        ? await q<Row>(`select ${COLUMNS} from connections where connector = $1 order by id`, [connectorId])
        : await q<Row>(`select ${COLUMNS} from connections order by id`)
      return rows.map((r) => toConnection(r, false))
    },
    get: async (id) => {
      const [row] = await q<Row>(`select ${COLUMNS} from connections where id = $1`, [id])
      return row ? toConnection(row, true) : undefined
    },
    async save(input) {
      await ready()
      await db.transaction(async (t) => {
        await t.query("insert into connections (id, uid, connector, name) values ($1, $2, $3, $4) on conflict (id) do nothing", [input.id, randomUUID(), input.connector, input.name ?? null])
        const [{ uid }] = (await t.query<{ uid: string }>("select uid from connections where id = $1 for update", [input.id])).rows as [{ uid: string }]
        const sealed = seal(ring, uid, input.credentials)
        await t.query(
          "update connections set connector = $2, name = $3, secret_ct = $4, secret_iv = $5, key_id = $6, secret_ref = null, updated_at = now() where id = $1",
          [input.id, input.connector, input.name ?? null, sealed.ct, sealed.iv, sealed.keyId],
        )
        await notify(t, input.id)
      })
      return input
    },
    async delete(id) {
      await ready()
      await db.transaction(async (t) => {
        await t.query("delete from connections where id = $1", [id])
        await notify(t, id)
      })
    },
    configuredConnectorIds: async () => new Set((await q<{ connector: string }>("select distinct connector from connections")).map((r) => r.connector)),

    async rotate() {
      await ready()
      return db.transaction(async (t) => {
        const rows = (await t.query<Row>(`select ${COLUMNS} from connections where secret_ct is not null for update`)).rows
        let n = 0
        for (const r of rows) {
          if (!needsRotation(ring, { keyId: r.key_id! })) continue
          const sealed = seal(ring, r.uid, open(ring, r.uid, { ct: r.secret_ct!, iv: r.secret_iv!, keyId: r.key_id! }))
          await t.query("update connections set secret_ct = $2, secret_iv = $3, key_id = $4, updated_at = now() where id = $1", [r.id, sealed.ct, sealed.iv, sealed.keyId])
          await notify(t, r.id)
          n++
        }
        return n
      })
    },
    async keyReport() {
      const rows = await q<{ key_id: string; n: string }>("select key_id, count(*) as n from connections where secret_ct is not null group by key_id")
      return Object.fromEntries(rows.map((r) => [r.key_id, Number(r.n)]))
    },
    async checkKey() {
      try {
        const [row] = await q<{ value: { uid: string; ct: string; iv: string; keyId: string } }>("select value from settings where key = 'key-canary'")
        if (!row) {
          const uid = randomUUID()
          const s = seal(ring, uid, { canary: "ok" })
          await q("insert into settings (key, value) values ('key-canary', $1) on conflict (key) do nothing", [
            JSON.stringify({ uid, ct: s.ct.toString("base64"), iv: s.iv.toString("base64"), keyId: s.keyId }),
          ])
          return { ok: true }
        }
        const v = row.value
        open(ring, v.uid, { ct: Buffer.from(v.ct, "base64"), iv: Buffer.from(v.iv, "base64"), keyId: v.keyId })
        return { ok: true }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    },
  }
}

/**
 * Credentials behind a `secret_ref` (only `env:NAME`: a variable holding them as a JSON object of strings).
 * Errors name the connection and the variable, never its value — a JSON parse error would quote it.
 */
export function readSecretRef(connectionId: string, ref: string, env: NodeJS.ProcessEnv = process.env): { credentials: Record<string, string> } | { error: string } {
  const at = ref.indexOf(":")
  const [kind, name] = at < 0 ? [ref, ""] : [ref.slice(0, at), ref.slice(at + 1)]
  if (kind !== "env" || !name) return { error: `Connection ${connectionId}: unsupported secret_ref (only env:NAME)` }
  const raw = env[name]
  if (!raw) return { error: `Connection ${connectionId}: environment variable ${name} is not set` }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return { error: `Connection ${connectionId}: environment variable ${name} is not valid JSON (expected an object of credentials)` }
  }
  if (!json || typeof json !== "object" || Array.isArray(json) || Object.values(json).some((v) => typeof v !== "string"))
    return { error: `Connection ${connectionId}: environment variable ${name} must hold a JSON object of string credentials` }
  return { credentials: json as Record<string, string> }
}
