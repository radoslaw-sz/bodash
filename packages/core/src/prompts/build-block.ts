import type { PromptDefinition } from "./index"

/**
 * build-block: Claude Code adds a block to the catalog (a pull request in the
 * bodash repository) — new, or promoted from a sandbox block that proved
 * itself. Step 4 of the block choice. The Portal's part of a promotion is
 * deterministic: `promotedFrom` in the manifest → widgets migrate on read and
 * save (and back, when the block is gone), `/catalog/<id>/promotion` +
 * scripts/promotion-shots.mjs for the review, lint + tests as the gate.
 */

const json = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```"

const LINT = `Catalog blocks render on the Portal's server (env, files, credentials), so \`pnpm lint\` limits \`src/blocks/**\` (packages/ui-blocks/block-rules.js):
- imports only: \`react\`, \`zod\`, \`recharts\`, \`@bodash/ui/components/<name>\`, \`@bodash/ui/lib/utils\`, **types** from \`@bodash/core\`, \`../define\`, \`../format\`, \`../formatters\`, \`../list-item\`, \`../fixtures\`, \`../use-input-query\`, and the block's own \`./<id>.block\` / \`./<id>-view\`;
- never \`fetch\`, \`process\`, \`require\`, \`eval\`, \`Function\`, \`globalThis\`, \`window\`, \`document\`, storage, dynamic \`import()\`, \`import.meta\`, \`dangerouslySetInnerHTML\`. Re-reading data = \`useInputQuery\` only.`

function promotion(id: string, version?: number) {
  return `## 2. Promote the sandbox block \`${id}\`${version ? ` (newest: v${version})` : ""}
The catalog block is the reviewed, tested version of the sandbox block. Widgets that use a promoted version switch to it by themselves once the PR is merged and deployed (on every read and save of a view, on every store) — **never** edit views for it.

1. **Read it.** \`get_sandbox_block\` { id: "${id}" } → versions and \`usedBy\`. Then \`get_sandbox_block\` { id, version } for the newest version and every version a widget uses: code, props JSON Schema, inputs, fieldRefs, examples. \`get_view\` for the views in \`usedBy\` shows the props widgets really have.
2. **Pick \`versions\`.** A version can be promoted when the new zod props accept **as they are** (parse succeeds and no key is dropped) the props of its examples and of every widget using it. Never rename or restructure a prop: a promoted widget keeps its props, and a revert must get them back. Versions you leave out stay sandbox widgets (\`list_sandbox_blocks\` notes that a catalog version exists).
3. **Translate the contract.**

| Sandbox block | Catalog block |
|---|---|
| props JSON Schema | zod object: same keys and types, \`.describe()\` each, \`.optional()\` / \`.default()\` as the code assumes; no \`.strict()\` |
| \`inputs\` | \`manifest.inputs\` — copy when there is more than \`main\`; with only \`main\` omit it and set \`shapes\` to main's shapes |
| \`fieldRefs\` paths (\`"timeField"\`, \`"series[].field"\`, \`{ input, path }\`) | \`fieldRefs(props)\` returning the values: \`[p.timeField]\`, \`p.series.map((s) => s.field)\`, \`{ input: "deploys", field: p.x }\` |
| \`examples[].inputs.main.rows\` / other inputs | \`examples[].rows\` (+ \`shape\`) / \`examples[].inputs.<name>\` — **every example of every promoted version, same props and rows**; more may be added |
| \`BlockProps\` (\`props\`, \`inputs\`, \`theme\`) | \`BlockRenderProps\` (\`rows\`, \`shape\`, \`props\`, \`truncated\`, \`inputs\`, \`env\`, \`widget\`); theme = CSS tokens, nothing to pass |
| \`usePortal().query(input, { range })\` | \`query: true\` in the manifest + \`useInputQuery({ viewId: env?.viewId, widgetId: widget.id })\` in the client part; keep the controls visible but disabled while \`enabled\` is false (catalog preview, promotion page), so both sides look the same |
| \`tones\`, \`chartColor\`, \`timeAgo\` … from \`@bodash/sandbox\` | \`formatters.tsx\` / \`format.tsx\`, \`var(--chart-N)\` |

4. **Write the code.** \`packages/ui-blocks/src/blocks/${id}.block.tsx\`: the manifest and a server \`Component\` that passes serializable props on. State, effects or event handlers (pickers, hover) go into \`src/blocks/${id}-view.tsx\` with \`"use client"\` — the pattern of \`chart.block.tsx\` + \`chart-view.tsx\`. Import only the component from the view file: on the server its other exports are client references (a constant used in the zod schema breaks it) — define constants in the \`.block.tsx\` and pass them as props. Keep the sandbox code's look: the same \`@bodash/ui\` components and Tailwind classes work here. Then \`promotedFrom: { blockId: "${id}", versions: [...] }\` in the manifest (the catalog id may equal the sandbox id).
5. **Register and test** (§3 below). The tests also check promotions: examples accepted strictly, fields of every input, each sandbox version claimed by one block only.
6. **Compare.** Run the Portal on this branch, open \`/catalog/${id}/promotion\` (sandbox frame left, catalog block right, same props and rows) and capture it: \`node apps/portal/scripts/promotion-shots.mjs ${id} --out promotion-shots\` (one PNG per version × example). Differences beyond pixels are bugs.
7. **Pull request** on branch \`block/${id}\` (\`gh pr create\`). The description has:
   - what it shows, \`promotedFrom\` versions, and the widgets that will switch (\`usedBy\`);
   - **What this code can do besides rendering**: state, effects, event handlers, \`useInputQuery\` calls (which input, which ranges) — or "nothing";
   - **Imports**: every import of the new files;
   - **Screenshots sandbox vs catalog** for each version in \`versions\`;
   - "Revert = widgets go back to the sandbox block (they keep \`origin\`); keep the sandbox versions."
8. After merge and deploy: \`get_view\` on a view from \`usedBy\` shows \`block: "${id}"\` with \`origin\`. Do not delete the sandbox versions — they are the way back.`
}

function newBlock(id: string) {
  return `## 2. Write the block
If this block exists as a sandbox block (\`get_sandbox_block\` { id }), stop and run \`get_prompt('build-block', { id })\` again once the Portal lists it: that is a promotion, with its own steps.

Create \`packages/ui-blocks/src/blocks/${id}.block.tsx\` with \`export default defineBlock({ manifest, Component })\` (see \`table.block.tsx\`, \`list.block.tsx\`, \`stat-row.block.tsx\`):
- \`manifest.id\` = "${id}", \`title\`, and a \`description\` written for an AI choosing blocks: when to use it, which transform/shape it needs, what not to use it for.
- \`shapes\`: the data shapes it renders (list | grouped | series); \`accepts\`: entity kinds for lists, or "any". More than one source: \`inputs\` ({ main, <name> } with shapes; widgets then add \`sources.<name>\`).
- \`props\`: a zod object; describe every prop (\`.describe()\`), give defaults. Reference data fields by name (strings), never hard-code entity fields.
- \`fieldRefs(props)\`: every field name the props point at — the Portal validates them against the source's output.
- \`examples\`: at least one { name, props, shape?, rows } with small data from \`src/fixtures.ts\` (add fixtures there if needed).
- \`Component\` gets { rows, data, shape, props, truncated }: render only. Charts or state: a "use client" file like \`chart-view.tsx\`. Use \`@bodash/ui\` components, theme tokens and the formatters (\`FormattedValue\`, \`formatText\`, tones in \`formatters.tsx\`).
- PR (§4): what it shows, an example widget spec, a screenshot, what the code can do besides rendering, its imports.`
}

export const buildBlock: PromptDefinition = {
  name: "build-block",
  description:
    "Add a UI block to the catalog — new, or promoted from a sandbox block that proved itself (its widgets then switch by themselves). Run inside the bodash repository; ends with a pull request.",
  args: [
    { name: "id", description: "Block id, kebab-case, e.g. 'heatmap' (a sandbox block's id to promote it)", required: true },
    { name: "purpose", description: "What the block shows and for which views, e.g. 'commits per weekday × hour'" },
  ],
  render: ({ catalog, args }) => {
    const id = args.id ?? "<id>"
    const sandbox = catalog.sandboxBlocks?.find((b) => b.id === id)
    return `# Task: add the \`${id}\` block to BoDash${sandbox ? " (promotion of a sandbox block)" : ""}

Purpose: ${args.purpose ?? sandbox?.description ?? "(ask the user what it should show)"}

## 1. Check first
A catalog block is code that every user runs. Check that no existing block plus a \`source.transform\` (where, groupBy with time buckets, aggregate, sort, limit) can express it — the catalog is below. Formatting differences (columns, labels, tones) are props, not new blocks. If something close exists, propose that instead and stop.${sandbox?.promotedTo ? `\n\nNote: v${sandbox.version} of \`${id}\` is already promoted to \`${sandbox.promotedTo}\` — only versions not covered yet are left.` : ""}

${sandbox ? promotion(id, sandbox.version) : newBlock(id)}

${LINT}

## 3. Register and test
\`\`\`
pnpm --filter @bodash/ui-blocks gen          # registers src/blocks/*.block.tsx
pnpm --filter @bodash/ui-blocks test -- -u   # writes the new block's snapshots
pnpm typecheck && pnpm test && pnpm lint
\`\`\`
Open the snapshot and check the markup makes sense.

## 4. Pull request
Branch \`block/${id}\`; commit the block, fixtures and snapshot; \`gh pr create\`.

## Existing blocks
${json(catalog.blocks.map((b) => ({ id: b.id, shapes: b.shapes, description: b.description })))}`
  },
}
