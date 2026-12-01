import { blockFieldRefs, blockShapes, MAIN_INPUT, type Entity } from "@bodash/core"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { FIXTURE_NOW } from "./fixtures"
import { builtinBlocks } from "./registry.gen"

/**
 * Every block × every example from the registry: props are valid, the
 * fields they point at exist in the rows, and the render matches its
 * snapshot. A new *.block.tsx is covered as soon as it is registered.
 */

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(FIXTURE_NOW)
})
afterAll(() => vi.useRealTimers())

describe.each(builtinBlocks.map((b) => [b.manifest.id, b] as const))("%s", (_, block) => {
  it("has examples", () => expect(block.manifest.examples.length).toBeGreaterThan(0))

  it.each(block.manifest.examples.map((e) => [e.name, e] as const))("%s", (_, example) => {
    const shape = example.shape ?? "list"
    expect(blockShapes(block.manifest)).toContain(shape)
    const props = block.manifest.props.safeParse(example.props)
    expect(props.success, props.success ? "" : props.error.message).toBe(true)
    // grouped rows are { key, items }: item fields count too
    const records = shape === "grouped" ? example.rows.flatMap((r) => [r, ...((r.items as Record<string, unknown>[]) ?? [])]) : example.rows
    const fields = new Set(records.flatMap((r) => Object.keys(r)))
    for (const ref of blockFieldRefs(block.manifest.fieldRefs?.(props.data) ?? []).get(MAIN_INPUT) ?? []) expect(fields, `field "${ref}"`).toContain(ref)
    const html = renderToStaticMarkup(
      <block.Component
        widget={{ id: "example", block: block.manifest.id }}
        data={(shape === "list" ? example.rows : []) as Entity[]}
        shape={shape}
        rows={example.rows}
        props={props.data}
        truncated={example.truncated}
      />,
    )
    expect(html).toMatchSnapshot()
  })
})
