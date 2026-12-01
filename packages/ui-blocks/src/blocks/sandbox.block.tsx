import { SANDBOX_LIMITS, SandboxWidgetPropsSchema } from "@bodash/core"
import { defineBlock } from "../define"
import { SandboxFrame } from "./sandbox-frame"

export default defineBlock({
  manifest: {
    id: "sandbox",
    title: "Sandbox block",
    description: `An AI-written block (custom React code) rendered in an isolated frame — for what no catalog block can show (heatmaps, graphs, joins across sources). props: { blockId, version, props } — version is pinned; block ids and their props come from list_sandbox_blocks / the catalog's sandboxBlocks. \`source\` feeds the block's input "main", \`sources.<name>\` its other inputs (each with its own range / transform). New blocks: get_prompt('build-sandbox-block'). The frame gets only the rows (≤ ${SANDBOX_LIMITS.dataBytes / 1024 / 1024} MB), never credentials.`,
    accepts: "any",
    shapes: ["list", "grouped", "series"],
    props: SandboxWidgetPropsSchema,
    examples: [{ name: "Commit heatmap", props: { blockId: "commit-heatmap", version: 1, props: { title: "Commits by hour" } }, rows: [] }],
    defaultWidth: 12,
  },
  Component: ({ widget, props, inputs, env }) =>
    env?.sandbox ? (
      <SandboxFrame
        blockId={props.blockId}
        version={props.version}
        props={props.props}
        inputs={inputs ?? {}}
        viewId={env.viewId}
        widgetId={widget.id}
        runtimeHash={env.sandbox.runtimeHash}
        origin={env.sandbox.origin}
        title={widget.title}
      />
    ) : (
      <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        Sandbox block “{props.blockId}” v{props.version} — rendered in an isolated frame on views and the dashboard.
      </p>
    ),
})
