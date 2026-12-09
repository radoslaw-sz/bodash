/**
 * @bodash-app/sdk: what an extension (a customer's own connector or block) may
 * import. Everything here is a public contract with semver (`SDK_VERSION`);
 * the packages behind it are the Portal's internals and may change freely.
 * The built-in connectors and blocks import from here too, so the SDK cannot
 * lack something a real connector or block needs.
 * `src/sdk.test.ts` freezes the list: adding a name is a minor, removing or
 * changing one a major.
 *
 *   import { defineConnector, perValue } from "@bodash-app/sdk"
 *   import { defineBlock } from "@bodash-app/sdk"
 *   import { describeConnectorSources, describeConnectorData } from "@bodash-app/sdk/testing"
 */

// ---- connectors
export { defineConnector, perValue, toFetchResult, isQueryBudgetError, QueryBudgetError, MAX_PAGES, readCapability, connectorCapabilities } from "@bodash/core"
export type {
  BindFn,
  BindValue,
  Connector,
  ConnectorBinding,
  ConnectorManifest,
  ConnectorResource,
  Credentials,
  CredentialField,
  DataWarning,
  DimensionValue,
  DimensionValuesLoader,
  FetchContext,
  FetchResult,
  NativeDimension,
  Query,
  ResourceParam,
  ViewSpecInput,
} from "@bodash/core"

// ---- what connectors return
export { ENTITY_KINDS } from "@bodash/core"
export type { Commit, Deployment, Entity, EntityKind, ErrorEntity, Issue, Monitor, PipelineRun, Project, PullRequest } from "@bodash/core"
// A kind of the connector's own (`manifest.entities`), for data no built-in kind describes: records are `CustomEntity`.
export type { AnyEntity, CustomEntity, EntityKindDeclaration, FieldMeta, FieldType } from "@bodash/core"

// ---- blocks
export { defineBlock } from "./block"
export type { BlockDefinition, BlockEnv, BlockInput, BlockRenderProps } from "./block"
export type { BlockExample, BlockFieldRef, BlockInputSpec, BlockManifest } from "@bodash/core"

// ---- the SDK itself
export { SDK_VERSION, sdkSatisfies } from "./version"
