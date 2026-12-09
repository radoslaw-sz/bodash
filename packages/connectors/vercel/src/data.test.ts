import { describeConnectorData } from "@bodash-app/sdk/testing"
import { vercelConnector } from "./index"

// Records match their entity kinds: the live fetch over recorded API responses (recordings/), and the mocks.
describeConnectorData(vercelConnector, import.meta.dirname)
