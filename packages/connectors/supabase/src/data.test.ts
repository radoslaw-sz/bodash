import { describeConnectorData } from "@bodash-app/sdk/testing"
import { supabaseConnector } from "./index"

// Records match their entity kinds: the live fetch over recorded API responses (recordings/), and the mocks.
describeConnectorData(supabaseConnector, import.meta.dirname)
