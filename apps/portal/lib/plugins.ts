import { Registry, type Connector } from "@devportal/core"
import { builtinBlocks, type BlockDefinition } from "@devportal/ui-blocks"
import { githubConnector } from "@devportal/connector-github"
import { vercelConnector } from "@devportal/connector-vercel"

/**
 * The single place where plugins are wired into the Portal.
 * Adding a connector = add a package under packages/connectors and register it here.
 */
export const connectors = new Registry<Connector>("connector").register(githubConnector, vercelConnector)

export const blocks = new Registry<BlockDefinition>("block").register(...builtinBlocks)
