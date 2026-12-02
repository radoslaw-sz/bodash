export const metadata = { title: "Usage ping · BoDash" }

const sent = [
  ["instanceId", "A random id generated on your instance. Not derived from your hostname, network or anything else."],
  ["version, apiVersion", "The BoDash release and API version you run."],
  ["repositories, views", "How many repositories were scanned and how many views exist."],
  ["connections", "How many connections you have per built-in integration, e.g. { github: 2, vercel: 1 }. Integrations you wrote yourself are never listed."],
]

const never = ["Names of repositories, views, people or accounts", "URLs, hostnames or IP addresses (the receiving server does not store them)", "Credentials, tokens or anything from your data sources"]

export default function TelemetryPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="font-mono text-xs tracking-widest text-signal uppercase">Usage ping</p>
      <h1 className="mt-4 text-4xl leading-tight font-medium tracking-tight">What the anonymous ping sends</h1>
      <p className="text-ink/80 mt-4 text-lg leading-snug">
        It is <strong>off</strong> unless you turn it on: <code>bodash init</code> asks, and a deployment without
        <code> BODASH_TELEMETRY=1</code> sends nothing. When on, your instance sends one small JSON message a day. Setup
        in the app shows the exact message.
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
      <p className="text-ink/80 mt-10 text-sm">
        We use the counts to see which versions are in use and whether instances grow beyond a first try.
        Turn it off any time with <code>BODASH_TELEMETRY=0</code>.
      </p>
    </main>
  )
}
