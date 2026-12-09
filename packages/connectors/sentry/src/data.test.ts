import { describeConnectorData } from "@bodash-app/sdk/testing"
import { sentryConnector } from "./index"

// Records match their entity kinds: the live fetch over recorded API responses (recordings/), and the mocks.
describeConnectorData(sentryConnector, import.meta.dirname)
