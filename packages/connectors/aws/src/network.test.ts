import { describeConnectorSources } from "@bodash/sdk/testing"

// A connector reaches the network only through ctx.http (cache, budget, SSRF guard).

describeConnectorSources(import.meta.dirname)
