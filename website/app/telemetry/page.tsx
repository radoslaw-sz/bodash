export const metadata = { title: "Usage ping · BoDash" }

const sent = [
  ["instanceId", "A random id generated on your instance. Not derived from your hostname, network or anything else."],
  ["version, apiVersion", "The BoDash release and API version you run."],
  ["repositories, views", "How many repositories were scanned and how many views exist."],
  ["connections", "How many connections you have per built-in integration, e.g. { github: 2, vercel: 1 }. Integrations you wrote yourself are never listed."],
]

const never = ["Names of repositories, views, people or accounts", "URLs or hostnames of your instance", "Credentials, tokens or anything from your data sources"]

const receiverUrl = "https://github.com/radoslaw-sz/bodash-telemetry"

export default function TelemetryPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="font-mono text-xs tracking-widest text-signal uppercase">Usage ping</p>
      <h1 className="mt-4 text-4xl leading-tight font-medium tracking-tight">What the anonymous ping sends</h1>
      <p className="text-ink/80 mt-4 text-lg leading-snug">
        <code>bodash new</code> asks, showing what it sends; the answer defaults to <strong>yes</strong>. It stays{" "}
        <strong>off</strong> without a terminal (CI, scripts), with <code>--no-telemetry</code> or{" "}
        <code>DO_NOT_TRACK=1</code>, and a deployment without <code>BODASH_TELEMETRY=1</code> sends nothing. When on,
        your instance sends one small JSON message a day. Setup in the app shows the exact message.
      </p>
      <h2 className="mt-10 text-xl font-medium">Sent</h2>
      <dl className="mt-3 divide-y">
        {sent.map(([k, v]) => (
          <div key={k} className="py-3">
            <dt className="font-mono text-sm">{k}</dt>
            <dd className="text-ink/80 text-sm">{v}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-10 text-xl font-medium">Never sent</h2>
      <ul className="mt-3 list-disc pl-5 text-sm">
        {never.map((n) => <li key={n}>{n}</li>)}
      </ul>
      <h2 className="mt-10 text-xl font-medium">Where it goes</h2>
      <div className="text-ink/80 mt-3 space-y-3 text-sm">
        <p>
          One HTTPS request to <code>telemetry.bodash.app</code>. The receiver is open source:{" "}
          <a href={receiverUrl} className="underline">bodash-telemetry</a>. It keeps the counts above with the date
          they arrived, one row per instance and one per instance per day, and nothing else.
        </p>
        <p>
          Your IP address reaches the server, as with any request on the internet. Our code does not read, store or log
          it. The receiver runs on Vercel, whose own request logs record request metadata, including the IP address,
          as any host&apos;s logs do; those logs are covered by Vercel&apos;s privacy policy, not by us.
        </p>
        <p>
          To send the ping somewhere else, or to your own receiver, set <code>BODASH_TELEMETRY_URL</code>.
        </p>
      </div>
      <p className="text-ink/80 mt-10 text-sm">
        We use the counts to see which versions are in use and whether instances grow beyond a first try.
        Turn it off any time with <code>BODASH_TELEMETRY=0</code>.
      </p>
    </main>
  )
}
