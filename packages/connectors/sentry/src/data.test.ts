import { describeConnectorData } from "@bodash-app/sdk/testing"
import { sentryConnector } from "./index"

// Records match their entity kinds. Mocks only for now: recordings of the live API come per connector (recordings/<resource>.json).
describeConnectorData(sentryConnector, import.meta.dirname, { recordings: false })
