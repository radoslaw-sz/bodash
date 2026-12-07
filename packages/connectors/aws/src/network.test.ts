import { describeConnectorSources } from "@bodash-app/sdk/testing"

// A connector reaches the network only through ctx.http (cache, budget, SSRF guard).

describeConnectorSources(import.meta.dirname)
