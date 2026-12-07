import { expect, it } from "vitest"
import { connectorInternalImports, connectorNetworkBypasses } from "./connector-scan"

export { connectorInternalImports, connectorNetworkBypasses } from "./connector-scan"

/** Put in a connector's test: `describeConnectorSources(import.meta.dirname)`. */
export function describeConnectorSources(srcDir: string) {
  it("reaches the network only through ctx.http", () => {
    expect(connectorNetworkBypasses(srcDir), "these files use the network directly").toEqual([])
  })
  it("imports BoDash only through @bodash-app/sdk", () => {
    expect(connectorInternalImports(srcDir), "import these from @bodash-app/sdk instead").toEqual([])
  })
}
