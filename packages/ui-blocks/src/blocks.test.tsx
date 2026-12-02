import { blockFieldRefs, blockInputs, blockShapes, exampleInputs, strictAccepts, type Entity } from "@bodash/core"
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

  it.runIf(!!block.manifest.inputs)("declares main among its inputs (the widget's source)", () => {
    expect(Object.keys(block.manifest.inputs!)).toContain("main")
  })

  it.runIf(!!block.manifest.promotedFrom)("is promoted from sandbox versions whose examples it takes as they are", () => {
    const { versions } = block.manifest.promotedFrom!
    expect(versions.length).toBeGreaterThan(0)
    // A promoted widget keeps its props: every example (the sandbox block's examples come along) must pass strictly.
    const accepts = strictAccepts(block.manifest.props)
    for (const e of block.manifest.examples) expect(accepts(e.props), `example "${e.name}" props`).toBe(true)
  })

  it.each(block.manifest.examples.map((e) => [e.name, e] as const))("%s", (_, example) => {
    const shape = example.shape ?? "list"
    expect(blockShapes(block.manifest)).toContain(shape)
    const props = block.manifest.props.safeParse(example.props)
    expect(props.success, props.success ? "" : props.error.message).toBe(true)
    // Every input of the example (main = rows), declared by the block; the fields the props point at exist in it.
    const inputs = exampleInputs(example)
    const declared = blockInputs(block.manifest)
    for (const name of Object.keys(inputs)) expect(Object.keys(declared), `example input "${name}"`).toContain(name)
    for (const [name, fields] of blockFieldRefs(block.manifest.fieldRefs?.(props.data) ?? [])) {
      // grouped rows are { key, items }: item fields count too
      const input = inputs[name]
      const records = input?.shape === "grouped" ? input.rows.flatMap((r) => [r, ...((r.items as Record<string, unknown>[]) ?? [])]) : (input?.rows ?? [])
      const present = new Set(records.flatMap((r) => Object.keys(r)))
      for (const field of fields) expect(present, `field "${field}" of input "${name}"`).toContain(field)
    }
    const html = renderToStaticMarkup(
      <block.Component
        widget={{ id: "example", block: block.manifest.id }}
        data={(shape === "list" ? example.rows : []) as Entity[]}
        shape={shape}
        rows={example.rows}
        props={props.data}
        truncated={example.truncated}
        inputs={block.manifest.inputs ? inputs : undefined}
      />,
    )
    expect(html).toMatchSnapshot()
  })
})

describe("promotions", () => {
  it("claim each sandbox version at most once", () => {
    const claims = builtinBlocks.flatMap((b) => (b.manifest.promotedFrom?.versions ?? []).map((v) => `${b.manifest.promotedFrom!.blockId}@${v}`))
    expect(new Set(claims).size).toBe(claims.length)
  })
})
