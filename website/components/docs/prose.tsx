import type { ReactNode } from "react"

export function PageTitle({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <>
      <p className="font-mono text-xs tracking-widest text-signal uppercase">{eyebrow}</p>
      <h1 className="mt-3 text-3xl leading-tight font-medium tracking-tight">{children}</h1>
    </>
  )
}

export function H2({ children }: { children: ReactNode }) {
  return <h2 className="mt-10 mb-3 text-xl font-medium">{children}</h2>
}

export function P({ children }: { children: ReactNode }) {
  return <p className="text-ink/80 mt-3 max-w-2xl text-sm leading-relaxed">{children}</p>
}

export function UL({ children }: { children: ReactNode }) {
  return (
    <ul className="text-ink/80 mt-3 max-w-2xl list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
      {children}
    </ul>
  )
}

export function C({ children }: { children: ReactNode }) {
  return <code className="bg-ink/8 px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
}

export function Code({ children }: { children: string }) {
  return (
    <pre className="bg-ink text-paper mt-4 max-w-3xl overflow-x-auto p-4 font-mono text-xs leading-relaxed">
      {children.trim()}
    </pre>
  )
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-4 max-w-3xl overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-ink/30 border-b">
            {head.map((h) => (
              <th key={h} className="py-2 pr-4 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-ink/15 border-b align-top">
              {row.map((cell, j) => (
                <td key={j} className="text-ink/80 py-2 pr-4">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="border-signal text-ink/80 mt-4 max-w-2xl border-l-2 pl-4 text-sm leading-relaxed">
      {children}
    </p>
  )
}
