import { expect, it } from "vitest"
import type { Connector } from "../connector"
import { checkConnectorData, scanRecordingSecrets, type ConnectorDataOptions } from "./connector-data"
import { connectorInternalImports, connectorNetworkBypasses } from "./connector-scan"

export { connectorInternalImports, connectorNetworkBypasses } from "./connector-scan"
export { checkConnectorData, replayHttp, scanRecordingSecrets, type Recording, type RecordedResponse } from "./connector-data"

/** Put in a connector's test: `describeConnectorSources(import.meta.dirname)`. */
export function describeConnectorSources(srcDir: string) {
  it("reaches the network only through ctx.http", () => {
    expect(connectorNetworkBypasses(srcDir), "these files use the network directly").toEqual([])
  })
  it("imports BoDash only through @bodash-app/sdk", () => {
    expect(connectorInternalImports(srcDir), "import these from @bodash-app/sdk instead").toEqual([])
  })
}

/**
 * Put in a connector's test: `describeConnectorData(connector, import.meta.dirname)` (the folder with
 * `recordings/`). Each resource's live fetch runs against its recording (raw API responses, replayed
 * through `ctx.http`) and its mocks run too; every record is checked strictly against the entity kind.
 * Recordings are checked for real-looking emails and tokens as well.
 */
export function describeConnectorData(connector: Connector, dir: string, opts: ConnectorDataOptions = {}) {
  it("returns records that match their entity kinds (mocks and recorded live responses)", async () => {
    const report = await checkConnectorData(connector, dir, opts)
    expect(report.errors, "records that do not match their entity kind").toEqual([])
    expect(report.warnings, "recordings").toEqual([])
  })
  it("keeps personal data and secrets out of its recordings", () => {
    expect(scanRecordingSecrets(dir), "replace with fake values (emails @example.com)").toEqual([])
  })
}
