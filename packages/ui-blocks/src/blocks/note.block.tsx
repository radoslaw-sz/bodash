import { z } from "zod"
import { defineBlock } from "../define"

export default defineBlock({
  manifest: {
    id: "note",
    title: "Note",
    description: "Static text without a data source. Use for explanations, links or TODOs inside a view.",
    accepts: [],
    props: z.object({ text: z.string() }),
    examples: [{ name: "Note", props: { text: "Static text inside a view — explanations, links or TODOs." }, rows: [] }],
    defaultWidth: 12,
  },
  Component: ({ props: { text } }) => <p className="text-sm whitespace-pre-wrap text-muted-foreground">{text}</p>,
})
