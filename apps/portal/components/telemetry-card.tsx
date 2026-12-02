import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bodash/ui/components/card"
import { getDb } from "@/lib/db"
import { currentUsage, pingState, pingUrl } from "@/lib/telemetry"

/** Setup: whether the anonymous usage ping is on and exactly what it sends — shown even while it is off. */
export async function TelemetryCard() {
  const db = getDb()
  if (!db) return null // the ping needs the Postgres deployment
  const state = pingState()
  const payload = state.last?.payload ?? (await currentUsage(db).catch(() => undefined))
  return (
    <Card>
      <CardHeader>
        <CardTitle>Anonymous usage ping: {state.enabled ? "on" : "off"}</CardTitle>
        <CardDescription>
          {state.enabled ? (
            <>Once a day to <code>{pingUrl()}</code>. {state.last ? `Last attempt ${new Date(state.last.at).toLocaleString()}: ${state.last.ok ? "delivered" : "not delivered (tries again tomorrow)"}.` : "The first one goes out shortly after start-up."} Turn it off with <code>BODASH_TELEMETRY=0</code>.</>
          ) : (
            <>Nothing is sent. Turn it on with <code>BODASH_TELEMETRY=1</code> to help us see how BoDash is used; this is all it would contain:</>
          )}
        </CardDescription>
      </CardHeader>
      {payload && (
        <CardContent>
          <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">{JSON.stringify(payload, null, 2)}</pre>
        </CardContent>
      )}
    </Card>
  )
}
