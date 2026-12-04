import { checkScan, DEMO_SCAN_RESULT, ScanResultSchema } from "@bodash/core"
import { describe, expect, it } from "vitest"
import { connectors } from "./plugins"

/**
 * The first-run "Use demo scan result" button submits DEMO_SCAN_RESULT. It must pass the same check a real
 * scan does against this build's connectors: a proposal for a connector that has since been built is refused.
 */
describe("demo scan result", () => {
  it("passes checkScan against the registered connectors", () => {
    const scan = ScanResultSchema.parse({ ...DEMO_SCAN_RESULT, scannedAt: new Date().toISOString() })
    expect(checkScan(scan, connectors.list().map((c) => c.manifest.id)).errors).toEqual([])
  })
})
