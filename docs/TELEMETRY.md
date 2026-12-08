# Usage ping

Anonymous, counts only; on by default when the user answers yes in `bodash new`. Public explanation for users:
`website/app/telemetry/page.tsx`.

## Switch

The instance sends only when `BODASH_TELEMETRY=1` (`telemetryEnabled`, `packages/store-postgres/src/usage.ts`).
`bodash new` decides what it writes to `.env` (`telemetryChoice`, `apps/cli/src/install-files.ts`):
`--telemetry` / `--no-telemetry` win; `DO_NOT_TRACK=1` → off; on a terminal it shows the contents and asks,
default **yes**; without a terminal (CI, scripts) or with `--yes` nobody sees the question, so it is **off**.
A bare compose, Terraform or Helm deployment never sends. Setup shows the exact payload (`apps/portal/components/telemetry-card.tsx`), also
while the ping is off.

## Payload (`UsagePing`)

```json
{ "instanceId": "uuid", "version": "1.4.2", "apiVersion": 1, "repositories": 3, "views": 7, "connections": { "github": 2, "vercel": 1 } }
```

Connections are per built-in integration only; ids with a namespace (`acme.jira`) are the customer's own and
are dropped. Nothing else leaves the instance. "Environments" and "users" are not collected: a single admin
password is not a user count, and environments are per-connector dimensions without one definition yet.

## Sending

Once a day (first one a minute after start-up), one POST, 5 s timeout, no retries, failures swallowed
(`sendPing`, `apps/portal/lib/telemetry.ts`). URL: `BODASH_TELEMETRY_URL`, default
`https://telemetry.bodash.app/v1/ping`. Redirects are refused.

## Receiver

Lives in its own repository: [radoslaw-sz/bodash-telemetry](https://github.com/radoslaw-sz/bodash-telemetry)
(Vercel Function + Neon Postgres, deployed at `telemetry.bodash.app`). A function plus two tables:
`POST /v1/ping` → validate against the shape above (reject unknown keys, cap sizes), upsert by `instanceId` with `last_seen`, keep daily rows for trends. **Do not log or store source IPs.**
Answer 204. The metric the product cares about is derived from these rows (instances with ≥ N views and
connections).
