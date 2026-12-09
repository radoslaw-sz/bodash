import { describeConnectorData } from "@bodash-app/sdk/testing"
import { gitlabConnector } from "./index"

// Records match their entity kinds: the live fetch over recorded API responses (recordings/), and the mocks.
describeConnectorData(gitlabConnector, import.meta.dirname)
