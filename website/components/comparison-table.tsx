import { comparisonColumns, comparisonRows } from "@/lib/comparison"

export function ComparisonTable() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-ink/30 border-b">
            <th className="w-36 py-3 pr-4" />
            {comparisonColumns.map((col, i) => (
              <th
                key={col}
                className={`px-3 py-3 font-medium ${i === 0 ? "bg-ink text-paper" : ""}`}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {comparisonRows.map((row) => (
            <tr key={row.label} className="border-ink/15 border-b align-top">
              <th scope="row" className="text-ink/60 py-3 pr-4 font-mono text-xs font-normal">
                {row.label}
              </th>
              {row.cells.map((cell, i) => (
                <td
                  key={i}
                  className={`px-3 py-3 leading-snug ${i === 0 ? "bg-signal/10 font-medium" : "text-ink/75"}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
