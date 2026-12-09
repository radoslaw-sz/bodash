import { describeConnectorData } from "@bodash-app/sdk/testing"
import { awsConnector } from "./index"

// Records match their entity kinds. Mocks only for now: recordings of the live API come per connector (recordings/<resource>.json).
describeConnectorData(awsConnector, import.meta.dirname, { recordings: false })
