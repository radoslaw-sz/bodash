import { commitList } from "./blocks/commit-list"
import { deploymentList } from "./blocks/deployment-list"
import { note } from "./blocks/note"
import { pipelineRuns } from "./blocks/pipeline-runs"
import { projectGrid } from "./blocks/project-grid"
import { pullRequestTable } from "./blocks/pull-request-table"
import { statCard } from "./blocks/stat-card"
import { table } from "./blocks/table"
import { chart } from "./blocks/chart"
import type { BlockDefinition } from "./define"

export { defineBlock, type BlockDefinition, type BlockRenderProps } from "./define"
export { WidgetFrame, type WidgetFrameProps } from "./widget-frame"
export * from "./format"
export * from "./formatters"

/** All built-in blocks. The app registers them in its block registry. */
export const builtinBlocks: BlockDefinition[] = [
  table,
  chart,
  statCard,
  commitList,
  pullRequestTable,
  pipelineRuns,
  deploymentList,
  projectGrid,
  note,
]
